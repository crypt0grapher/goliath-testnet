# Goliath Testnet - Validator Onboarding Guide

## Table of Contents
1. [Overview](#overview)
2. [Requirements](#requirements)
3. [Onboarding Process](#onboarding-process)
4. [For New Validators](#for-new-validators)
5. [For Council Members](#for-council-members)
6. [Technical Setup](#technical-setup)
7. [Staking and Rewards](#staking-and-rewards)
8. [Monitoring and Maintenance](#monitoring-and-maintenance)
9. [FAQ](#faq)

---

## Overview

The **Goliath Testnet** is a permissioned public blockchain network running on Hedera/Hiero technology with the following characteristics:

- **Chain ID**: 8901 (0x22c5)
- **Native Token**: XCN
- **Consensus**: Byzantine Fault Tolerant (BFT) with Hashgraph
- **Validator Model**: Permissioned with council governance
- **Minimum Stake**: 10,000 XCN
- **Maximum Stake**: 10,000,000 XCN

The network operates with a **Dynamic Address Book** (DAB) system enabled through HIP-869, allowing new validators to join without code modifications, subject to council approval.

---

## Requirements

### For New Validators

#### Hardware Requirements
- **CPU**: 16+ cores (AMD EPYC or Intel Xeon recommended)
- **RAM**: 32GB minimum (64GB recommended)
- **Storage**: 1TB NVMe SSD (2TB recommended)
- **Network**: 1Gbps dedicated connection
- **Static IP**: Required for network connectivity

#### Software Requirements
- **Operating System**: Ubuntu 22.04 LTS or 24.04 LTS
- **Docker**: v27.3.1+
- **Docker Compose**: v2.29.7+
- **OpenSSL**: For certificate generation
- **Git**: For repository access

#### Financial Requirements
- **Minimum XCN Stake**: 10,000 XCN
- **Operational Fund**: Additional XCN for transaction fees
- **Council Approval Fee**: 100 XCN (one-time)

### For Council Members
- Access to council governance keys
- Ability to sign multi-sig transactions
- Understanding of HIP-869 and NodeCreate transactions

---

## Onboarding Process

### Phase 1: Preparation (New Validator)
1. **Infrastructure Setup**
   - Provision server meeting requirements
   - Configure firewall and networking
   - Install required software

2. **Generate Node Keys**
   - Create ED25519 consensus keys
   - Generate TLS certificates
   - Calculate certificate hash

3. **Submit Application**
   - Complete validator application form
   - Provide technical specifications
   - Submit stake commitment proof

### Phase 2: Council Review
1. **Technical Review**
   - Verify infrastructure capabilities
   - Check network connectivity
   - Validate certificate hash

2. **Stake Verification**
   - Confirm XCN balance
   - Verify stake commitment

3. **Governance Vote**
   - Council members review application
   - Minimum 3 of 4 approvals required
   - Decision communicated within 72 hours

### Phase 3: Node Addition
1. **NodeCreate Transaction**
   - Council submits transaction
   - New validator signs as admin
   - Transaction executed on-chain

2. **Activation**
   - Node added to address book
   - Activation at next maintenance window
   - Full consensus participation begins

### Phase 4: Staking
1. **Stake Delegation**
   - Validator stakes minimum XCN
   - Stake registered on-chain
   - Rewards begin accruing

---

## For New Validators

### Step 1: Prepare Your Infrastructure

```bash
# Update system
sudo apt-get update && sudo apt-get upgrade -y

# Install Docker
curl -fsSL https://get.docker.com -o get-docker.sh
sudo sh get-docker.sh
sudo usermod -aG docker $USER

# Install Docker Compose
sudo curl -L "https://github.com/docker/compose/releases/download/v2.29.7/docker-compose-$(uname -s)-$(uname -m)" -o /usr/local/bin/docker-compose
sudo chmod +x /usr/local/bin/docker-compose

# Create directory structure
sudo mkdir -p /opt/goliath/{config,keys,tls,node-data}
sudo chown -R $USER:$USER /opt/goliath
```

### Step 2: Generate Node Keys

```bash
cd /opt/goliath

# Generate ED25519 consensus key pair
openssl genpkey -algorithm ED25519 -out keys/consensus.pem
openssl pkey -in keys/consensus.pem -pubout -out keys/consensus.pub

# Generate TLS certificate for gRPC
openssl req -x509 -newkey ed25519 -days 3650 -nodes \
    -keyout tls/node-grpc.key -out tls/node-grpc.crt \
    -subj "/CN=goliath-node-NEW/O=Goliath/C=US"

# Generate TLS certificate for gossip
openssl req -x509 -newkey ed25519 -days 3650 -nodes \
    -keyout tls/node-gossip.key -out tls/node-gossip.crt \
    -subj "/CN=goliath-node-NEW-gossip/O=Goliath/C=US"

# Calculate certificate hash (required for NodeCreate)
python3 << 'EOF'
import hashlib
import unicodedata

with open('tls/node-grpc.crt', 'r') as f:
    pem = f.read()

pem_nfd = unicodedata.normalize('NFKD', pem)
cert_hash = hashlib.sha384(pem_nfd.encode('utf-8')).hexdigest()

print(f"Certificate Hash: {cert_hash}")
with open('tls/node-grpc.hash', 'w') as f:
    f.write(cert_hash)
EOF
```

### Step 3: Prepare Application

Create a file `validator-application.json`:

```json
{
  "validator_info": {
    "organization": "Your Organization Name",
    "contact_email": "validator@example.com",
    "contact_telegram": "@your_handle",
    "website": "https://your-website.com"
  },
  "technical_specs": {
    "server_location": "City, Country",
    "server_provider": "Provider Name",
    "cpu": "AMD EPYC 7763 64-Core",
    "ram": "128GB DDR4 ECC",
    "storage": "2TB NVMe SSD",
    "bandwidth": "10Gbps unmetered",
    "static_ip": "YOUR.SERVER.IP.ADDRESS",
    "gossip_port": 6008,
    "grpc_port": 50218
  },
  "certificates": {
    "grpc_cert_hash": "PASTE_YOUR_CERT_HASH_HERE",
    "consensus_public_key": "PASTE_YOUR_CONSENSUS_PUB_KEY_HERE"
  },
  "stake_commitment": {
    "initial_stake_xcn": 50000,
    "wallet_address": "0x...",
    "proof_of_funds_tx": "0x..."
  }
}
```

### Step 4: Submit to Council

Send your application to the Goliath Council:
- Email: council@goliath-testnet.org
- Include `validator-application.json`
- Include your TLS certificate (`tls/node-grpc.crt`)
- Include consensus public key (`keys/consensus.pub`)

### Step 5: Deploy Node Software

Once approved, deploy your node:

```bash
# Create docker-compose.yml
cat > /opt/goliath/docker-compose.yml << 'EOF'
version: "3.8"

services:
  goliath-node:
    image: "gcr.io/hedera-registry/consensus-node:0.64.0"
    container_name: goliath-node-NEW
    hostname: goliath-node-NEW
    user: root
    restart: unless-stopped
    environment:
      NODE_ID: ${NODE_ID}  # Will be assigned by council
      NODE_ACCOUNT_ID: ${NODE_ACCOUNT_ID}  # Will be assigned
      GOSSIP_PORT: 6008
      GRPC_PORT: 50218
      PLATFORM_JAVA_HEAP_MIN: 4g
      PLATFORM_JAVA_HEAP_MAX: 28g
      HEDERA_NETWORK_NAME: "Goliath testnet"
      HEDERA_NATIVE_TOKEN_SYMBOL: "XCN"
      HEDERA_CHAIN_ID: "8901"
      HEDERA_BLOCK_STREAM_ENABLED: "true"
      HEDERA_ADDRESS_BOOK_DYNAMIC: "true"
      HEDERA_NODE_STAKE_REWARD_ENABLED: "true"
    volumes:
      - /opt/goliath/node-data:/opt/hgcapp/services-hedera/HapiApp2.0/data
      - /opt/goliath/config:/opt/hgcapp/services-hedera/HapiApp2.0/data/config
      - /opt/goliath/tls/node-grpc.crt:/opt/hgcapp/services-hedera/HapiApp2.0/hedera.crt:ro
      - /opt/goliath/tls/node-grpc.key:/opt/hgcapp/services-hedera/HapiApp2.0/hedera.key:ro
      - /opt/goliath/keys:/opt/hgcapp/services-hedera/HapiApp2.0/data/keys:ro
    ports:
      - "6008:6001/tcp"
      - "50218:50211/tcp"
    networks:
      - goliath-network

networks:
  goliath-network:
    driver: bridge
EOF

# Start the node
docker-compose up -d

# Monitor logs
docker-compose logs -f
```

### Step 6: Stake Your XCN

After node activation, stake your XCN:

```javascript
// stake-xcn.js
const { Client, AccountUpdateTransaction, PrivateKey, AccountId } = require('@hashgraph/sdk');

async function stakeXCN() {
    const client = Client.forNetwork({
        '10.10.1.1:50211': new AccountId(4),
        '10.10.1.1:50212': new AccountId(5),
        '10.10.1.1:50213': new AccountId(6),
        '10.10.1.1:50214': new AccountId(7)
    });

    const operatorId = AccountId.fromString("YOUR_ACCOUNT_ID");
    const operatorKey = PrivateKey.fromString("YOUR_PRIVATE_KEY");
    client.setOperator(operatorId, operatorKey);

    const stakeTx = await new AccountUpdateTransaction()
        .setAccountId(operatorId)
        .setStakedNodeId(YOUR_NODE_ID)  // Assigned by council
        .setDeclineStakingReward(false)
        .execute(client);

    const receipt = await stakeTx.getReceipt(client);
    console.log("Staking status:", receipt.status.toString());
}

stakeXCN().catch(console.error);
```

---

## For Council Members

### Reviewing Applications

1. **Verify Technical Requirements**
```bash
# Check connectivity to applicant's server
nmap -p 6008,50218 APPLICANT_IP

# Verify certificate
openssl x509 -in applicant-cert.crt -text -noout

# Calculate and verify hash
python3 verify-cert-hash.py applicant-cert.crt
```

2. **Verify Stake**
```javascript
// Check XCN balance
const balance = await accountInfoQuery
    .setAccountId(applicantAccountId)
    .execute(client);
console.log("XCN Balance:", balance.balance.toString());
```

### Approving New Validators

```javascript
// council-approve-validator.js
const {
    Client,
    NodeCreateTransaction,
    ServiceEndpoint,
    KeyList,
    PrivateKey,
    PublicKey,
    AccountId
} = require('@hashgraph/sdk');

async function approveValidator(applicationData) {
    const client = Client.forNetwork({
        '10.10.1.1:50211': new AccountId(4)
    });

    // Council member operator
    const councilMemberId = AccountId.fromString("0.0.3");
    const councilMemberKey = PrivateKey.fromString("COUNCIL_PRIVATE_KEY");
    client.setOperator(councilMemberId, councilMemberKey);

    // Create council-controlled admin key (3 of 4 threshold)
    const councilKeys = [
        PublicKey.fromString("COUNCIL_KEY_1"),
        PublicKey.fromString("COUNCIL_KEY_2"),
        PublicKey.fromString("COUNCIL_KEY_3"),
        PublicKey.fromString("COUNCIL_KEY_4")
    ];
    const adminKey = new KeyList(councilKeys, 3);

    // Create NodeCreate transaction
    const nodeCreateTx = await new NodeCreateTransaction()
        .setNodeId(applicationData.assignedNodeId)
        .setAccountId(applicationData.assignedAccountId)
        .setDescription(applicationData.description)
        .setGossipEndpoints([
            new ServiceEndpoint()
                .setIpAddressV4(applicationData.ipAddress)
                .setPort(applicationData.gossipPort)
        ])
        .setServiceEndpoints([
            new ServiceEndpoint()
                .setIpAddressV4(applicationData.ipAddress)
                .setPort(applicationData.grpcPort)
        ])
        .setGrpcCertificateHash(Buffer.from(applicationData.certHash, 'hex'))
        .setAdminKey(adminKey)
        .setMinStake(10000_00000000n)  // 10,000 XCN in tinybars
        .setMaxStake(10000000_00000000n)  // 10M XCN in tinybars
        .freezeWith(client);

    // Sign with council member key
    const signedTx = await nodeCreateTx.sign(councilMemberKey);

    // Save for other council members to sign
    const txBytes = signedTx.toBytes();
    require('fs').writeFileSync(`node-create-${applicationData.nodeId}.bin`, txBytes);

    console.log("NodeCreate transaction created and signed");
    console.log("Send to other council members for additional signatures");

    return txBytes;
}
```

### Multi-Signature Collection

```javascript
// council-sign-transaction.js
const { Transaction, PrivateKey } = require('@hashgraph/sdk');
const fs = require('fs');

async function signNodeCreation(txFile, councilMemberKey) {
    // Load transaction
    const txBytes = fs.readFileSync(txFile);
    const transaction = Transaction.fromBytes(txBytes);

    // Sign with council member's key
    const privateKey = PrivateKey.fromString(councilMemberKey);
    const signedTx = await transaction.sign(privateKey);

    // Save signed version
    const signedBytes = signedTx.toBytes();
    const outputFile = txFile.replace('.bin', `-signed-${Date.now()}.bin`);
    fs.writeFileSync(outputFile, signedBytes);

    console.log(`Transaction signed and saved to ${outputFile}`);
    return outputFile;
}

// Usage
signNodeCreation('node-create-8.bin', 'COUNCIL_MEMBER_2_KEY');
```

### Executing Approved Transaction

```javascript
// council-execute-transaction.js
const { Client, Transaction, AccountId, PrivateKey } = require('@hashgraph/sdk');
const fs = require('fs');

async function executeNodeCreation(signedTxFiles) {
    const client = Client.forNetwork({
        '10.10.1.1:50211': new AccountId(4)
    });

    // Load fully signed transaction (with 3+ council signatures)
    const finalTxBytes = fs.readFileSync(signedTxFiles[signedTxFiles.length - 1]);
    const transaction = Transaction.fromBytes(finalTxBytes);

    // Execute
    const response = await transaction.execute(client);
    const receipt = await response.getReceipt(client);

    console.log("NodeCreate executed!");
    console.log("Node ID:", receipt.nodeId);
    console.log("Status:", receipt.status.toString());

    return receipt.nodeId;
}
```

---

## Technical Setup

### Network Architecture

```
┌──────────────────────────────────────────────────────────┐
│                    Goliath Testnet                        │
├──────────────────────────────────────────────────────────┤
│                                                           │
│  ┌─────────────────┐         ┌─────────────────┐        │
│  │  Council Nodes  │         │ Validator Nodes │        │
│  │   (Nodes 1-4)   │◄────────►│   (Nodes 5+)   │        │
│  └─────────────────┘         └─────────────────┘        │
│           │                           │                  │
│           ▼                           ▼                  │
│  ┌─────────────────────────────────────────────┐        │
│  │           Consensus Layer (BFT)              │        │
│  └─────────────────────────────────────────────┘        │
│                       │                                  │
│                       ▼                                  │
│  ┌─────────────────────────────────────────────┐        │
│  │    Mirror Node (REST, gRPC, Web3, Block)    │        │
│  └─────────────────────────────────────────────┘        │
│                       │                                  │
│                       ▼                                  │
│  ┌─────────────────────────────────────────────┐        │
│  │      JSON-RPC Relay (EVM Compatibility)     │        │
│  └─────────────────────────────────────────────┘        │
│                                                           │
└──────────────────────────────────────────────────────────┘
```

### Port Configuration

| Service | Port | Protocol | Description |
|---------|------|----------|-------------|
| Gossip | 6001-6999 | TCP | Node-to-node communication |
| gRPC | 50211-50299 | TCP | Client API access |
| Mirror REST | 5551 | HTTP | REST API queries |
| Mirror gRPC | 5600 | gRPC | Stream subscriptions |
| JSON-RPC | 7546 | HTTP | EVM-compatible RPC |
| WebSocket | 8546 | WS | Real-time subscriptions |
| Block Node | 8080 | HTTP | Block data access |
| Explorer | 8090 | HTTP | Web interface |

### Firewall Rules

```bash
# Required inbound rules for validators
sudo ufw allow 6008/tcp  # Gossip
sudo ufw allow 50218/tcp # gRPC
sudo ufw allow 22/tcp    # SSH (restrict source)
sudo ufw enable
```

---

## Staking and Rewards

### Staking Mechanism

1. **Minimum Stake**: 10,000 XCN required
2. **Maximum Stake**: 10,000,000 XCN per node
3. **Reward Rate**: Variable based on network parameters
4. **Reward Period**: Daily at 00:00 UTC
5. **Unstaking Period**: 7 days cooldown

### Reward Calculation

```javascript
// Calculate estimated rewards
function calculateRewards(stakedAmount, rewardRate, days) {
    const dailyReward = stakedAmount * (rewardRate / 365);
    const totalReward = dailyReward * days;
    const apr = (rewardRate * 100);

    return {
        daily: dailyReward,
        total: totalReward,
        apr: apr
    };
}

// Example: 50,000 XCN staked at 8% APR for 30 days
const rewards = calculateRewards(50000, 0.08, 30);
console.log(`Daily: ${rewards.daily.toFixed(2)} XCN`);
console.log(`30-day: ${rewards.total.toFixed(2)} XCN`);
console.log(`APR: ${rewards.apr}%`);
```

### Claiming Rewards

Rewards are automatically distributed daily. To check your rewards:

```javascript
// check-rewards.js
const fetch = require('node-fetch');

async function checkRewards(accountId) {
    const response = await fetch(
        `http://goliath-coordinator:5551/api/v1/accounts/${accountId}/rewards`
    );
    const data = await response.json();

    console.log("Total Rewards:", data.rewards);
    console.log("Pending Rewards:", data.pending_rewards);
    console.log("Last Reward:", data.last_reward_timestamp);
}

checkRewards("0.0.10");
```

---

## Monitoring and Maintenance

### Health Checks

```bash
# Check node status
docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"

# Check logs
docker logs -f goliath-node-NEW --tail 100

# Check consensus participation
grep "ACTIVE" /opt/goliath/node-data/logs/hgcaa.log

# Monitor resource usage
docker stats goliath-node-NEW
```

### Monitoring Stack

Deploy Prometheus and Grafana for monitoring:

```yaml
# monitoring-compose.yml
version: "3.8"

services:
  node-exporter:
    image: prom/node-exporter:latest
    ports:
      - "9100:9100"
    restart: unless-stopped

  prometheus:
    image: prom/prometheus:latest
    volumes:
      - ./prometheus.yml:/etc/prometheus/prometheus.yml
    ports:
      - "9090:9090"
    restart: unless-stopped

  grafana:
    image: grafana/grafana:latest
    ports:
      - "3000:3000"
    environment:
      - GF_SECURITY_ADMIN_PASSWORD=secure_password
    restart: unless-stopped
```

### Alerts

Configure alerts for critical events:

```yaml
# prometheus-alerts.yml
groups:
  - name: validator_alerts
    rules:
      - alert: NodeDown
        expr: up{job="goliath-node"} == 0
        for: 5m
        annotations:
          summary: "Validator node is down"

      - alert: HighMemoryUsage
        expr: (node_memory_MemTotal_bytes - node_memory_MemFree_bytes) / node_memory_MemTotal_bytes > 0.9
        for: 10m
        annotations:
          summary: "High memory usage detected"

      - alert: DiskSpaceLow
        expr: node_filesystem_avail_bytes{mountpoint="/"} / node_filesystem_size_bytes{mountpoint="/"} < 0.1
        for: 5m
        annotations:
          summary: "Low disk space"
```

---

## FAQ

### General Questions

**Q: How long does the onboarding process take?**
A: Typically 3-7 days from application to full activation.

**Q: Can I run multiple nodes?**
A: Yes, but each requires separate approval and infrastructure.

**Q: What happens if my node goes offline?**
A: Brief outages (<1 hour) are tolerated. Extended downtime may result in stake penalties.

**Q: How are council members selected?**
A: Initial council consists of founding validators. Future members elected by stake-weighted vote.

### Technical Questions

**Q: Can I change my node's IP address?**
A: Yes, through a NodeUpdate transaction approved by council.

**Q: How do I upgrade my node software?**
A: Follow official upgrade announcements. Typically involves Docker image update.

**Q: What's the minimum bandwidth requirement?**
A: 1Gbps dedicated, with at least 10TB monthly transfer.

**Q: Can I use cloud providers?**
A: Yes, AWS, GCP, Azure, and other major providers are acceptable.

### Staking Questions

**Q: Can I unstake anytime?**
A: Yes, but there's a 7-day cooldown period before funds are released.

**Q: Are rewards compounded automatically?**
A: No, rewards are distributed to your account but not auto-staked.

**Q: What's the slash condition?**
A: Malicious behavior or extended downtime (>24 hours) may result in stake slashing.

**Q: How do I increase my stake?**
A: Execute an AccountUpdate transaction with the new stake amount.

---

## Support Channels

- **Technical Support**: support@goliath-testnet.org
- **Council Contact**: council@goliath-testnet.org
- **Telegram Community**: https://t.me/goliath_validators
- **Discord**: https://discord.gg/goliath-testnet
- **Documentation**: https://docs.goliath-testnet.org

---

## Appendix

### Useful Commands

```bash
# Check node sync status
docker exec goliath-node-NEW cat /opt/hgcapp/services-hedera/HapiApp2.0/output/swirlds.log | grep "current round"

# Export node metrics
curl http://localhost:9090/metrics > node-metrics.txt

# Backup node keys
tar -czf node-keys-backup-$(date +%Y%m%d).tar.gz /opt/goliath/keys/

# Check certificate expiry
openssl x509 -in /opt/goliath/tls/node-grpc.crt -noout -enddate

# Test gRPC connectivity
grpcurl -plaintext localhost:50218 list

# Monitor network traffic
iftop -i eth0 -f "port 6008 or port 50218"
```

### Emergency Procedures

In case of issues:

1. **Node Crash**:
   - Check logs: `docker logs goliath-node-NEW`
   - Restart: `docker-compose restart`
   - Contact support if issue persists

2. **Network Split**:
   - Verify connectivity to other nodes
   - Check firewall rules
   - Coordinate with council for network-wide issues

3. **Key Compromise**:
   - Immediately notify council
   - Prepare new keys
   - Council will execute NodeUpdate to rotate keys

---

*Last Updated: January 2025*
*Version: 1.0.0*