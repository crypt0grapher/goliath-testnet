#!/bin/bash

################################################################################
# Goliath Testnet Deployment Script
# Deploys a 7-node Hedera/Hiero network with:
# - 4 nodes on bare metal coordinator
# - 3 nodes on VPS machines
# - Full mirror node, JSON-RPC relay, explorer, and monitoring stack
################################################################################

set -e

# Color codes for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Configuration
REPO_URL="https://github.com/crypt0grapher/goliath-testnet"
COORDINATOR_HOST="goliath-coordinator"
VPS_NODES=("goliath-consensus-1" "goliath-consensus-2" "goliath-consensus-3")

# SSH Keys
COORDINATOR_KEY="/Users/alex/.ssh/id_ed25519"
VPS_KEY="/Users/alex/.ssh/id_ed25519_vultr"

# Logging
LOG_FILE="/tmp/goliath-deployment-$(date +%Y%m%d-%H%M%S).log"

log_info() {
    echo -e "${GREEN}[INFO]${NC} $1" | tee -a "$LOG_FILE"
}

log_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1" | tee -a "$LOG_FILE"
}

log_error() {
    echo -e "${RED}[ERROR]${NC} $1" | tee -a "$LOG_FILE"
}

log_section() {
    echo -e "${BLUE}=================================================================================${NC}" | tee -a "$LOG_FILE"
    echo -e "${BLUE}$1${NC}" | tee -a "$LOG_FILE"
    echo -e "${BLUE}=================================================================================${NC}" | tee -a "$LOG_FILE"
}

# Function to execute commands on remote hosts
exec_remote() {
    local host=$1
    local key=$2
    local cmd=$3
    local user="crypt0grapher"

    log_info "Executing on $host: $cmd"
    ssh -i "$key" -o StrictHostKeyChecking=no "$user@$host" "$cmd" 2>&1 | tee -a "$LOG_FILE"
}

# Function to copy files to remote hosts
copy_to_remote() {
    local host=$1
    local key=$2
    local source=$3
    local dest=$4
    local user="crypt0grapher"

    log_info "Copying $source to $host:$dest"
    scp -i "$key" -o StrictHostKeyChecking=no -r "$source" "$user@$host:$dest" 2>&1 | tee -a "$LOG_FILE"
}

################################################################################
# Step 1: Generate TLS Certificates
################################################################################
generate_certificates() {
    log_section "Generating TLS Certificates for all nodes"

    mkdir -p tls
    cd tls

    for i in {1..7}; do
        if [ ! -f "node${i}-grpc.crt" ]; then
            log_info "Generating certificates for node${i}"

            # Generate gRPC certificate
            openssl req -x509 -newkey ed25519 -days 3650 -nodes \
                -keyout "node${i}-grpc.key" -out "node${i}-grpc.crt" \
                -subj "/CN=goliath-node${i}/O=Goliath/C=US" 2>&1 | tee -a "$LOG_FILE"

            # Generate gossip certificate
            openssl req -x509 -newkey ed25519 -days 3650 -nodes \
                -keyout "node${i}-gossip.key" -out "node${i}-gossip.crt" \
                -subj "/CN=goliath-node${i}-gossip/O=Goliath/C=US" 2>&1 | tee -a "$LOG_FILE"

            # Calculate certificate hash for HIP-869
            CERT_HASH=$(openssl x509 -in "node${i}-grpc.crt" -outform pem | \
                python3 -c "import sys, hashlib, unicodedata; pem = sys.stdin.read(); pem_nfd = unicodedata.normalize('NFKD', pem); print(hashlib.sha384(pem_nfd.encode('utf-8')).hexdigest())")

            echo "$CERT_HASH" > "node${i}-grpc.hash"
            log_info "Node${i} certificate hash: $CERT_HASH"
        else
            log_info "Certificates for node${i} already exist, skipping"
        fi
    done

    cd ..
}

################################################################################
# Step 2: Prepare Coordinator Node (Bare Metal)
################################################################################
prepare_coordinator() {
    log_section "Preparing Coordinator Node (Bare Metal - Nodes 1-4)"

    exec_remote "$COORDINATOR_HOST" "$COORDINATOR_KEY" "sudo mkdir -p /opt/goliath && sudo chown -R crypt0grapher:crypt0grapher /opt/goliath"

    # Clean existing deployment
    exec_remote "$COORDINATOR_HOST" "$COORDINATOR_KEY" "cd /opt/goliath && docker compose down -v || true"
    exec_remote "$COORDINATOR_HOST" "$COORDINATOR_KEY" "rm -rf /opt/goliath/* || true"

    # Clone repository
    exec_remote "$COORDINATOR_HOST" "$COORDINATOR_KEY" "cd /opt && git clone $REPO_URL goliath-temp"
    exec_remote "$COORDINATOR_HOST" "$COORDINATOR_KEY" "cp -r /opt/goliath-temp/* /opt/goliath/"
    exec_remote "$COORDINATOR_HOST" "$COORDINATOR_KEY" "rm -rf /opt/goliath-temp"

    # Copy certificates
    copy_to_remote "$COORDINATOR_HOST" "$COORDINATOR_KEY" "tls" "/opt/goliath/"

    # Copy environment file
    copy_to_remote "$COORDINATOR_HOST" "$COORDINATOR_KEY" ".env.goliath" "/opt/goliath/.env"

    # Create necessary directories
    exec_remote "$COORDINATOR_HOST" "$COORDINATOR_KEY" "mkdir -p /opt/goliath/{node-data,config,keys,prometheus,grafana,minio,block-node}"
    for i in {1..4}; do
        exec_remote "$COORDINATOR_HOST" "$COORDINATOR_KEY" "mkdir -p /opt/goliath/node-data/node${i}/{accountBalances,recordStreams,blockStreams,eventStreams,logs,stats}"
    done

    # Copy configuration files from repository
    exec_remote "$COORDINATOR_HOST" "$COORDINATOR_KEY" "cp /opt/goliath/compose-network/network-node/data/config/* /opt/goliath/config/ || true"

    # Create explorer configuration
    exec_remote "$COORDINATOR_HOST" "$COORDINATOR_KEY" "cat > /opt/goliath/explorer-networks.json << 'EOF'
[
  {
    \"name\": \"goliath\",
    \"displayName\": \"GOLIATH\",
    \"url\": \"http://rest:5551/\",
    \"ledgerID\": \"00\"
  }
]
EOF"

    # Create Prometheus configuration
    exec_remote "$COORDINATOR_HOST" "$COORDINATOR_KEY" "cat > /opt/goliath/prometheus/prometheus.yml << 'EOF'
global:
  scrape_interval: 15s
  evaluation_interval: 15s

scrape_configs:
  - job_name: 'goliath-nodes'
    static_configs:
      - targets:
        - 'goliath-node1:9090'
        - 'goliath-node2:9090'
        - 'goliath-node3:9090'
        - 'goliath-node4:9090'

  - job_name: 'mirror-node'
    static_configs:
      - targets:
        - 'importer:9090'
        - 'rest:9090'
        - 'grpc:9090'
        - 'web3:9090'
EOF"
}

################################################################################
# Step 3: Prepare VPS Nodes (5, 6, 7)
################################################################################
prepare_vps_nodes() {
    log_section "Preparing VPS Nodes (5, 6, 7)"

    local node_id=5
    for vps_host in "${VPS_NODES[@]}"; do
        log_info "Preparing VPS Node $node_id on $vps_host"

        # Clean existing deployment
        exec_remote "$vps_host" "$VPS_KEY" "sudo docker compose down -v || true"
        exec_remote "$vps_host" "$VPS_KEY" "sudo rm -rf /opt/goliath/* || true"
        exec_remote "$vps_host" "$VPS_KEY" "sudo mkdir -p /opt/goliath && sudo chown -R crypt0grapher:crypt0grapher /opt/goliath"

        # Create directory structure
        exec_remote "$vps_host" "$VPS_KEY" "mkdir -p /opt/goliath/{config,keys,tls,node-data}"
        exec_remote "$vps_host" "$VPS_KEY" "mkdir -p /opt/goliath/node-data/{accountBalances,recordStreams,blockStreams,eventStreams,logs,stats}"

        # Copy Docker compose file
        copy_to_remote "$vps_host" "$VPS_KEY" "deployment/vps-node${node_id}/docker-compose.yml" "/opt/goliath/"

        # Copy certificates
        copy_to_remote "$vps_host" "$VPS_KEY" "tls/node${node_id}-grpc.crt" "/opt/goliath/tls/"
        copy_to_remote "$vps_host" "$VPS_KEY" "tls/node${node_id}-grpc.key" "/opt/goliath/tls/"

        # Copy configuration files
        exec_remote "$vps_host" "$VPS_KEY" "cd /opt && git clone $REPO_URL goliath-temp"
        exec_remote "$vps_host" "$VPS_KEY" "cp /opt/goliath-temp/compose-network/network-node/data/config/* /opt/goliath/config/"
        exec_remote "$vps_host" "$VPS_KEY" "cp /opt/goliath-temp/compose-network/network-node/*.txt /opt/goliath/"
        exec_remote "$vps_host" "$VPS_KEY" "cp /opt/goliath-temp/compose-network/network-node/*.xml /opt/goliath/"
        exec_remote "$vps_host" "$VPS_KEY" "rm -rf /opt/goliath-temp"

        # Create .env file for VPS node
        exec_remote "$vps_host" "$VPS_KEY" "cat > /opt/goliath/.env << 'EOF'
COORDINATOR_IP=$(dig +short $COORDINATOR_HOST | head -1)
NODE${node_id}_EXTERNAL_IP=$(dig +short $vps_host | head -1)
EOF"

        ((node_id++))
    done
}

################################################################################
# Step 4: Start Coordinator Services
################################################################################
start_coordinator() {
    log_section "Starting Coordinator Services (Nodes 1-4 + Mirror + Relay)"

    # Start services
    exec_remote "$COORDINATOR_HOST" "$COORDINATOR_KEY" "cd /opt/goliath && docker compose -f docker-compose.goliath-7node.yml up -d"

    # Wait for services to be healthy
    log_info "Waiting for coordinator services to be healthy..."
    sleep 30

    # Check health
    exec_remote "$COORDINATOR_HOST" "$COORDINATOR_KEY" "docker ps --format 'table {{.Names}}\t{{.Status}}'"
}

################################################################################
# Step 5: Start VPS Nodes
################################################################################
start_vps_nodes() {
    log_section "Starting VPS Nodes (5, 6, 7)"

    local node_id=5
    for vps_host in "${VPS_NODES[@]}"; do
        log_info "Starting VPS Node $node_id on $vps_host"

        exec_remote "$vps_host" "$VPS_KEY" "cd /opt/goliath && docker compose up -d"

        # Check health
        sleep 10
        exec_remote "$vps_host" "$VPS_KEY" "docker ps --format 'table {{.Names}}\t{{.Status}}'"

        ((node_id++))
    done
}

################################################################################
# Step 6: Verify Network
################################################################################
verify_network() {
    log_section "Verifying Goliath Network"

    # Check Mirror Node REST API
    log_info "Checking Mirror Node REST API..."
    exec_remote "$COORDINATOR_HOST" "$COORDINATOR_KEY" "curl -s http://localhost:5551/api/v1/network/nodes | jq '.nodes | length'"

    # Check JSON-RPC Relay
    log_info "Checking JSON-RPC Relay..."
    exec_remote "$COORDINATOR_HOST" "$COORDINATOR_KEY" "curl -s -X POST http://localhost:7546 -H 'Content-Type: application/json' -d '{\"jsonrpc\":\"2.0\",\"method\":\"eth_chainId\",\"params\":[],\"id\":1}' | jq '.result'"

    # Check node connectivity
    log_info "Checking node connectivity..."
    for i in {1..4}; do
        port=$((50211 + i - 1))
        exec_remote "$COORDINATOR_HOST" "$COORDINATOR_KEY" "nc -zv localhost $port || true"
    done

    log_info "Deployment verification complete!"
}

################################################################################
# Step 7: Display Network Information
################################################################################
display_info() {
    log_section "Goliath Testnet Information"

    cat << EOF | tee -a "$LOG_FILE"

================================================================================
GOLIATH TESTNET DEPLOYED SUCCESSFULLY!
================================================================================

Network Details:
----------------
Chain ID: 8901 (0x22c5)
Native Token: XCN
Network Name: Goliath testnet

Nodes:
------
Node 1-4: Bare Metal Coordinator ($COORDINATOR_HOST)
Node 5: VPS 1 (${VPS_NODES[0]})
Node 6: VPS 2 (${VPS_NODES[1]})
Node 7: VPS 3 (${VPS_NODES[2]})

Endpoints:
----------
Consensus Nodes (gRPC):
  - Node 1: $COORDINATOR_HOST:50211
  - Node 2: $COORDINATOR_HOST:50212
  - Node 3: $COORDINATOR_HOST:50213
  - Node 4: $COORDINATOR_HOST:50214
  - Node 5: ${VPS_NODES[0]}:50215
  - Node 6: ${VPS_NODES[1]}:50216
  - Node 7: ${VPS_NODES[2]}:50217

Mirror Node:
  - REST API: http://$COORDINATOR_HOST:5551
  - gRPC: $COORDINATOR_HOST:5600
  - Web3: http://$COORDINATOR_HOST:8545

JSON-RPC Relay:
  - HTTP: http://$COORDINATOR_HOST:7546
  - WebSocket: ws://$COORDINATOR_HOST:8546

Explorer: http://$COORDINATOR_HOST:8090
Block Node: http://$COORDINATOR_HOST:8080

Monitoring:
  - Prometheus: http://$COORDINATOR_HOST:9090
  - Grafana: http://$COORDINATOR_HOST:3000 (admin/admin)

MinIO Console: http://$COORDINATOR_HOST:9001

Log File: $LOG_FILE

================================================================================

Next Steps:
-----------
1. Verify all nodes are healthy: docker ps
2. Check Mirror Node API: curl http://$COORDINATOR_HOST:5551/api/v1/network/nodes
3. Test JSON-RPC: curl -X POST http://$COORDINATOR_HOST:7546 -H "Content-Type: application/json" -d '{"jsonrpc":"2.0","method":"eth_chainId","params":[],"id":1}'
4. Access Explorer: http://$COORDINATOR_HOST:8090
5. Configure wallets with Chain ID 8901 and RPC URL http://$COORDINATOR_HOST:7546

For validator onboarding, see: docs/VALIDATOR_ONBOARDING.md
For admin tools, see: admin-tools/README.md

================================================================================
EOF
}

################################################################################
# Main Execution
################################################################################
main() {
    log_section "Starting Goliath Testnet Deployment"
    log_info "Log file: $LOG_FILE"

    # Check prerequisites
    log_info "Checking prerequisites..."
    command -v ssh >/dev/null 2>&1 || { log_error "SSH is required but not installed. Aborting."; exit 1; }
    command -v openssl >/dev/null 2>&1 || { log_error "OpenSSL is required but not installed. Aborting."; exit 1; }
    command -v python3 >/dev/null 2>&1 || { log_error "Python3 is required but not installed. Aborting."; exit 1; }
    command -v jq >/dev/null 2>&1 || { log_error "jq is required but not installed. Aborting."; exit 1; }

    # Execute deployment steps
    generate_certificates
    prepare_coordinator
    prepare_vps_nodes
    start_coordinator
    start_vps_nodes

    # Wait for network to stabilize
    log_info "Waiting for network to stabilize..."
    sleep 60

    verify_network
    display_info

    log_section "Deployment Complete!"
}

# Handle errors
trap 'log_error "Deployment failed at line $LINENO. Check log file: $LOG_FILE"' ERR

# Run main function
main "$@"
