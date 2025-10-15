Below is a **practical, copy‑pasteable blueprint** to bring up your 7‑node “**Goliath**” testnet (chain_id **8901** / 0x22c5, native symbol **XCN**), using the **Hiero Local Node** Docker layout as the base, while enabling **Dynamic Address Book (DAB)** and **NodeCreate/Update/Delete** via HIP‑869.

I’ll show:

1. what to install and where to put files under `/opt/goliath`,
2. which images/tags/branches to use,
3. a `docker compose` overlay that starts **4 local consensus nodes** (on your bare‑metal host) + **mirror**, **JSON‑RPC**, **explorer**, etc.,
4. how to **add nodes 5–7** (your VPS nodes) with **NodeCreate**, how council approvals fit in, and how to **activate** DAB updates (Stage‑1 requires a maintenance window).

Where I cite docs/specs, I link them so you can double‑check details (HIP‑869 transaction shapes, REST object fields, required signatures, freeze/upgrade semantics, JSON‑RPC environment, etc.). HIP‑869 explicitly says DAB changes are applied at the next maintenance window (freeze/upgrade), which is why there’s a short “activation” step below.

---

## 0) What HIP‑869 actually requires (in short)

* **New HAPI transactions**: `NodeCreate`, `NodeUpdate`, `NodeDelete` add/mod/remove nodes in the network’s on‑chain address book. Objects include `service_endpoints` (gRPC), `gossip_endpoints`, `grpc_certificate_hash`, `admin_key`, min/max stake, description, etc.
* **Who signs**: A **council governance key** (your “council key”) must authorize Node* ops; the **node’s own admin key** also signs for updates to its fields.
* **When active**: In **Stage‑1**, address‑book updates are **applied at the next maintenance window** (freeze/upgrade), not live immediately. (We’ll use a small freeze window to activate new nodes.)
* **Mirror REST** reflects DAB (you’ll see nodes via `/api/v1/network/nodes`).

---

## 1) Images / branches that work well together

Use the **Hiero** forks of the open‑source projects (they track Hedera upstream):

* **Consensus node (Hiero Services)**: `gcr.io/hedera-registry/consensus-node:0.64.0` or newer. HIP‑869 transactions are supported since well before 0.64; you can stay on **0.64.0** (the `.env` below already pins it).
* **Mirror node**: `gcr.io/mirrornode/*:0.133.1` (importer, grpc, rest, web3). 0.13x series includes `/api/v1/network/nodes` with HIP‑869 fields like `admin_key`, `min_stake`, `max_stake`, etc.
* **JSON‑RPC Relay**: `ghcr.io/hiero-ledger/hedera-json-rpc-relay:0.69.3` (set custom chain_id & native symbol).
* **Mirror Node Explorer**: `gcr.io/hedera-registry/hedera-mirror-node-explorer:24.4.0`. Networks are configured via a small JSON file.
* **Hiero Local Node** repo (compose files & scripts): **main branch**, use the repo’s multi‑node compose as the base and apply the override below.

> Your uploaded `.env` already pins **exact tags** (consensus 0.64.0; mirror 0.133.1; relay 0.69.3) and sets chain id **0x22c5** and symbol **XCN**; I keep those values below.

---

## 2) Prepare Ubuntu & Docker

On the **bare‑metal host** (Ubuntu 22.04/24.04):

```bash
sudo apt-get update && sudo apt-get install -y \
  ca-certificates curl gnupg lsb-release jq git make openssl

# Docker CE & compose plugin
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg \
 | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
echo \
"deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] \
 https://download.docker.com/linux/ubuntu $(lsb_release -cs) stable" \
 | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update && sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker $USER
```

(Logout/login once to pick up the `docker` group.)

---

## 3) Directory layout under `/opt/goliath`

```text
/opt/goliath
├─ src/
│  └─ hiero-local-node/                # cloned repo
├─ .env                                # environment variables (below)
├─ docker-compose.goliath.yml          # compose override (below)
├─ explorer-networks.json              # explorer networks config (below)
├─ config.multinode.txt                # base node config (we reuse repo’s sample; see note)
├─ settings.txt                        # default dev settings (reuse repo’s)
├─ log4j2.xml                          # default logging (reuse repo’s)
├─ tls/
│  ├─ node1-grpc.crt  node1-grpc.key   # TLS for gRPC
│  ├─ node1-gossip.crt node1-gossip.key# TLS for gossip (optional; can share)
│  └─ ... (node2..node4)
├─ node-data/
│  ├─ node1/   node2/   node3/   node4/   # persistent volumes for four local nodes
│  └─ record-streams/ accountBalances/ logs/ stats/  # created by compose
└─ mirror/
   ├─ db/       # postgres volume
   └─ config/   # optional mirror node application.yml overrides
```

> **Where to get `config.multinode.txt`, `settings.txt`, `log4j2.xml`:** copy the defaults from the **Hiero Local Node** repo’s `compose-network/network-node` folder and place them here. You do **not** need to change them to enable HIP‑869 / DAB; we rely on the runtime Node* transactions + the freeze activation step.

---

## 4) Clone the base repo

```bash
sudo mkdir -p /opt/goliath/src && sudo chown -R $USER: /opt/goliath
cd /opt/goliath/src
git clone https://github.com/hiero-ledger/hiero-local-node.git
```

We’ll **reuse** its standard `docker-compose.yml` and (optionally) `docker-compose.multinode.yml` as the base, then add our overlay. The repo docs describe the containers and envs that boot a full local network.

---

## 5) TLS for the four local nodes

You need a **SHA‑384 hash of each node’s gRPC certificate** when using `NodeCreate` (HIP‑869 `grpc_certificate_hash`). Generate simple self‑signed pairs (OK for private nets):

```bash
cd /opt/goliath/tls
for i in 1 2 3 4; do
  # gRPC
  openssl req -x509 -newkey ed25519 -days 3650 -nodes \
    -keyout node${i}-grpc.key -out node${i}-grpc.crt \
    -subj "/CN=goliath-node${i}"

  # Gossip (can reuse gRPC pair; shown separate for clarity)
  openssl req -x509 -newkey ed25519 -days 3650 -nodes \
    -keyout node${i}-gossip.key -out node${i}-gossip.crt \
    -subj "/CN=goliath-node${i}-gossip"
done
```

To compute the **HIP‑869 certificate hash** (UTF‑8 normalized PEM → SHA‑384), you can do:

```bash
# returns lowercase hex suitable for NodeCreate grpc_certificate_hash
openssl x509 -in node5-grpc.crt -outform pem \
 | python3 - <<'PY'
import sys, hashlib, unicodedata
pem = sys.stdin.read()
pem_nfd = unicodedata.normalize("NFKD", pem)
print(hashlib.sha384(pem_nfd.encode('utf-8')).hexdigest())
PY
```

HIP‑869 specifies the hash of the PEM TLS cert; you’ll use this for nodes 5–7 when you onboard them.

---

## 6) Put the `.env` in place

Create `/opt/goliath/.env` and paste (this matches your uploaded env with minor comments):

```ini
#### Image Names & Prefixes ####
HAVEGED_IMAGE_PREFIX=gcr.io/hedera-registry/
NETWORK_NODE_IMAGE_PREFIX=gcr.io/hedera-registry/
NETWORK_NODE_IMAGE_NAME=consensus-node
MIRROR_IMAGE_PREFIX=gcr.io/mirrornode/
MIRROR_POSTGRES_IMAGE=ghcr.io/mhga24/postgres:latest
RELAY_IMAGE_PREFIX=ghcr.io/hiero-ledger/
MIRROR_NODE_EXPLORER_IMAGE_PREFIX=gcr.io/hedera-registry/

#### Image Tags/Hashes ####
NETWORK_NODE_IMAGE_TAG=0.64.0
HAVEGED_IMAGE_TAG=0.64.0
MIRROR_IMAGE_TAG=0.133.1
RELAY_IMAGE_TAG=0.69.3
MIRROR_NODE_EXPLORER_IMAGE_TAG=24.4.0

#### Java Process Settings ####
PLATFORM_JAVA_HEAP_MIN=1g
PLATFORM_JAVA_HEAP_MAX=16g
PLATFORM_JAVA_OPTS="-XX:+UnlockExperimentalVMOptions -XX:+UseZGC -Xlog:gc*:gc.log"
GRPC_PLATFORM_JAVA_OPTS=""

#### Paths ####
APPLICATION_ROOT_PATH=/opt/goliath
APPLICATION_CONFIG_PATH=/opt/goliath
NETWORK_NODE_LOGS_ROOT_PATH=/opt/goliath/node-data

#### Mirror mem limits ####
MIRROR_GRPC_MEM_LIMIT=512m
MIRROR_IMPORTER_MEM_LIMIT=768m
MIRROR_REST_MEM_LIMIT=512m
MIRROR_WEB3_MEM_LIMIT=1024m
MIRROR_MONITOR_MEM_LIMIT=512m
MIRROR_WEB3_EVM_MODULARIZEDSERVICES=true
MIRROR_WEB3_EVM_MODULARIZEDTRAFFICPERCENT=1

#### MINIO ####
MINIO_ROOT_USER=minioadmin
MINIO_ROOT_PASSWORD=minioadmin

#### Relay / EVM ####
RELAY_CHAIN_ID=0x22c5             # 8901 decimal
RELAY_CLIENT_VERSION=Goliath-testnet/v1.0.0
RELAY_NETWORK_NAME=Goliath testnet
RELAY_NATIVE_SYMBOL=XCN
RELAY_HBAR_RATE_LIMIT_BASIC=500000000000
RELAY_HBAR_RATE_LIMIT_EXTENDED=600000000000
RELAY_HBAR_RATE_LIMIT_PRIVILEGED=700000000000
RELAY_WS_CONNECTION_LIMIT=10
RELAY_WS_CONNECTION_LIMIT_PER_IP=10
RELAY_WS_MAX_INACTIVITY_TTL=300000
RELAY_WS_MULTIPLE_ADDRESSES_ENABLED=false
RELAY_WS_SUBSCRIPTION_LIMIT=10

#### Explorer menu (local mirror REST) ####
DOCKER_LOCAL_MIRROR_NODE_MENU_NAME=GOLIATH
DOCKER_LOCAL_MIRROR_NODE_URL=http://rest:5551/

### Optional monitoring ###
PROMETHEUS_IMAGE_NAME=ghcr.io/mhga24/prom/prometheus
PROMETHEUS_IMAGE_TAG=v2.41.0
GRAFANA_IMAGE_NAME=ghcr.io/mhga24/grafana/grafana
GRAFANA_IMAGE_TAG=8.5.16

### Block Node (optional archival) ###
BLOCK_NODE_IMAGE_PREFIX=ghcr.io/hiero-ledger/
BLOCK_NODE_IMAGE_TAG=0.11.0
BLOCK_NODE_STORAGE_ROOT_PATH=/app/storage
BLOCK_NODE_JAVA_OPTS='-Xms16G -Xmx16G'
```

> The bolded parts (chain id 0x22c5 and symbol XCN) match your uploaded `.env`.

---

## 7) Compose overlay for **four local consensus nodes** + all services

Place this at `/opt/goliath/docker-compose.goliath.yml`.

> This file **extends** the base compose files from `hiero-local-node`. We only add/override services that differ (four nodes with distinct host ports; explorer network entry). The base repo already wires up **mirror importer, gRPC, REST, Web3**, **MinIO**, **Postgres**, **relay**, **envoy**, etc. We’re reusing that wiring instead of re‑implementing it here.

```yaml
version: "3.8"

x-node-common: &node-common
  image: "${NETWORK_NODE_IMAGE_PREFIX}${NETWORK_NODE_IMAGE_NAME}:${NETWORK_NODE_IMAGE_TAG}"
  user: root
  restart: unless-stopped
  mem_swappiness: 0
  environment:
    PLATFORM_JAVA_HEAP_MIN: "${PLATFORM_JAVA_HEAP_MIN}"
    PLATFORM_JAVA_HEAP_MAX: "${PLATFORM_JAVA_HEAP_MAX}"
    PLATFORM_JAVA_OPTS: ${PLATFORM_JAVA_OPTS}
    GRPC_PLATFORM_JAVA_OPTS: ${GRPC_PLATFORM_JAVA_OPTS}
  volumes:
    # Persist node data / logs and mount config files
    - "${NETWORK_NODE_LOGS_ROOT_PATH}/accountBalances:/opt/hgcapp/accountBalances"
    - "${NETWORK_NODE_LOGS_ROOT_PATH}/recordStreams:/opt/hgcapp/recordStreams"
    - "${APPLICATION_CONFIG_PATH}:/opt/hgcapp/services-hedera/HapiApp2.0/data/config"
    - "${NETWORK_NODE_LOGS_ROOT_PATH}/logs:/opt/hgcapp/services-hedera/HapiApp2.0/output"
    - "${APPLICATION_ROOT_PATH}/node-data/keys:/opt/hgcapp/services-hedera/HapiApp2.0/data/keys"
    - "${NETWORK_NODE_LOGS_ROOT_PATH}/stats:/opt/hgcapp/services-hedera/HapiApp2.0/data/stats"
    - "${APPLICATION_ROOT_PATH}/config.multinode.txt:/opt/hgcapp/services-hedera/HapiApp2.0/config.txt"
    - "${APPLICATION_ROOT_PATH}/settings.txt:/opt/hgcapp/services-hedera/HapiApp2.0/settings.txt"
    - "${APPLICATION_ROOT_PATH}/log4j2.xml:/opt/hgcapp/services-hedera/HapiApp2.0/log4j2.xml"
    - "${APPLICATION_ROOT_PATH}/tls/node1-grpc.crt:/opt/hgcapp/services-hedera/HapiApp2.0/hedera.crt:ro"
    - "${APPLICATION_ROOT_PATH}/tls/node1-grpc.key:/opt/hgcapp/services-hedera/HapiApp2.0/hedera.key:ro"

services:
  # --- Four consensus nodes on the bare-metal host ---
  goliath-node1:
    <<: *node-common
    container_name: goliath-node1
    hostname: node1
    environment:
      <<: *node-common.environment
      NODE_ID: 1
      NODE_ACCOUNT_ID: 0.0.4
      GOSSIP_PORT: 6001
      GRPC_PORT: 50211
    volumes:
      <<: *node-common.volumes
      - "${APPLICATION_ROOT_PATH}/tls/node1-grpc.crt:/opt/hgcapp/services-hedera/HapiApp2.0/hedera.crt:ro"
      - "${APPLICATION_ROOT_PATH}/tls/node1-grpc.key:/opt/hgcapp/services-hedera/HapiApp2.0/hedera.key:ro"
    ports:
      - "6001:6001/tcp"
      - "50211:50211/tcp"       # 50211→container 50211
    healthcheck:
      test: ["CMD","grep","-Ei","Now current platform status = ACTIVE|Hedera - HederaNode#0 is ACTIVE","/opt/hgcapp/services-hedera/HapiApp2.0/output/hgcaa.log"]
      interval: 30s
      timeout: 10s
      retries: 10
      start_period: 10s

  goliath-node2:
    <<: *node-common
    container_name: goliath-node2
    hostname: node2
    environment:
      <<: *node-common.environment
      NODE_ID: 2
      NODE_ACCOUNT_ID: 0.0.5
      GOSSIP_PORT: 6002
      GRPC_PORT: 50211
    volumes:
      <<: *node-common.volumes
      - "${APPLICATION_ROOT_PATH}/tls/node2-grpc.crt:/opt/hgcapp/services-hedera/HapiApp2.0/hedera.crt:ro"
      - "${APPLICATION_ROOT_PATH}/tls/node2-grpc.key:/opt/hgcapp/services-hedera/HapiApp2.0/hedera.key:ro"
    ports:
      - "6002:6001/tcp"
      - "50212:50211/tcp"       # map unique host port→container 50211

  goliath-node3:
    <<: *node-common
    container_name: goliath-node3
    hostname: node3
    environment:
      <<: *node-common.environment
      NODE_ID: 3
      NODE_ACCOUNT_ID: 0.0.6
      GOSSIP_PORT: 6003
      GRPC_PORT: 50211
    volumes:
      <<: *node-common.volumes
      - "${APPLICATION_ROOT_PATH}/tls/node3-grpc.crt:/opt/hgcapp/services-hedera/HapiApp2.0/hedera.crt:ro"
      - "${APPLICATION_ROOT_PATH}/tls/node3-grpc.key:/opt/hgcapp/services-hedera/HapiApp2.0/hedera.key:ro"
    ports:
      - "6003:6001/tcp"
      - "50213:50211/tcp"

  goliath-node4:
    <<: *node-common
    container_name: goliath-node4
    hostname: node4
    environment:
      <<: *node-common.environment
      NODE_ID: 4
      NODE_ACCOUNT_ID: 0.0.7
      GOSSIP_PORT: 6004
      GRPC_PORT: 50211
    volumes:
      <<: *node-common.volumes
      - "${APPLICATION_ROOT_PATH}/tls/node4-grpc.crt:/opt/hgcapp/services-hedera/HapiApp2.0/hedera.crt:ro"
      - "${APPLICATION_ROOT_PATH}/tls/node4-grpc.key:/opt/hgcapp/services-hedera/HapiApp2.0/hedera.key:ro"
    ports:
      - "6004:6001/tcp"
      - "50214:50211/tcp"

  # --- JSON-RPC Relay overrides (names/ports per base compose) ---
  relay:
    environment:
      CHAIN_ID: "${RELAY_CHAIN_ID}"     # 0x22c5
      NETWORK_NAME: "${RELAY_NETWORK_NAME}"
      NATIVE_CURRENCY_SYMBOL: "${RELAY_NATIVE_SYMBOL}"
      CLIENT_VERSION: "${RELAY_CLIENT_VERSION}"
      # The base compose wires mirror REST/GRPC endpoints; we just override the network id/name

  # --- Explorer points at local mirror REST ---
  explorer:
    environment:
      MIRROR_NODE_URL: "http://rest:5551/"
    volumes:
      - /opt/goliath/explorer-networks.json:/usr/share/nginx/html/networks-config.json:ro
```

> The volumes/env stanza mirrors the style you used in your uploaded compose fragments (mounting `config.multinode.txt`, `settings.txt`, keys, `log4j2.xml`).

**How to run:**

```bash
cd /opt/goliath/src/hiero-local-node
# Base compose from the repo + your overlay
docker compose -f docker-compose.yml -f /opt/goliath/docker-compose.goliath.yml up -d
```

The **base compose** from the repo stands up Mirror (Postgres, importer, gRPC, REST, Web3), MinIO, Envoy, Prometheus/Grafana, and a default JSON‑RPC relay. We’re mainly **adding** 4 node services and pointing relay/explorer to your Goliath network, preserving the well‑tested wiring from the upstream project.

**Sanity checks:**

* Mirror REST: `curl http://127.0.0.1:5551/api/v1/network/nodes` → should list 4 nodes (IDs 1..4) with gossip + service endpoints, staking fields, etc.
* EVM/Web3: `curl http://127.0.0.1:7546` with `eth_chainId` should return **0x22c5** from the relay. Relay variables documented here.

---

## 8) Configure the Explorer to show “Goliath”

Create `/opt/goliath/explorer-networks.json`:

```json
[
  {
    "name": "goliath",
    "displayName": "GOLIATH",
    "url": "http://rest:5551/",
    "ledgerID": "00"
  }
]
```

(Explorer supports adding custom networks with a small JSON config.)

---

## 9) Define your **council key**

HIP‑869 requires **council authorization** of NodeCreate/Update/Delete. For a private testnet, the simplest approach is to use a **threshold key** (e.g., 2‑of‑3) and keep its private parts offline. The **payer** for Node* can be a special “governance account” controlled by that threshold key.

> In the upstream (Hedera) network, these authorizations are mapped via HAPI permissions to governance keys. On your fork, you can replicate the same semantics by using a **threshold key** as the payer for Node* transactions and **enable them in dev configs** (the default local‑node dev profile allows privileged ops). HIP‑869’s spec itself covers the required signatures.

You can store the council private keys on the bare‑metal box (in an HSM/Hashicorp Vault in production) and **co‑sign** NodeCreate requests with your council key plus each node’s admin key (as required for that node’s fields).

---

## 10) Onboarding **nodes 5–7** (VPS) with a **dynamic address book**

### 10.1 On each VPS (node5..node7)

1. Install Docker (as above).
2. Create a smaller single‑service compose (one consensus node per VPS). Use the **same image tag** and port 50211 inside the container, but expose different **host** ports.
3. Generate TLS for each VPS (`node5-grpc.crt`/`.key`). Extract the **SHA‑384 hash**; this becomes the `grpc_certificate_hash` in **NodeCreate**.

Minimal per‑VPS compose snippet (example node5):

```yaml
services:
  goliath-node5:
    image: "gcr.io/hedera-registry/consensus-node:0.64.0"
    container_name: goliath-node5
    hostname: node5
    environment:
      NODE_ID: 5
      NODE_ACCOUNT_ID: 0.0.8
      GOSSIP_PORT: 6005
      GRPC_PORT: 50211
      PLATFORM_JAVA_HEAP_MIN: 1g
      PLATFORM_JAVA_HEAP_MAX: 16g
    volumes:
      - /opt/goliath/tls/node5-grpc.crt:/opt/hgcapp/services-hedera/HapiApp2.0/hedera.crt:ro
      - /opt/goliath/tls/node5-grpc.key:/opt/hgcapp/services-hedera/HapiApp2.0/hedera.key:ro
      - /opt/goliath/config.multinode.txt:/opt/hgcapp/services-hedera/HapiApp2.0/config.txt:ro
      - /opt/goliath/settings.txt:/opt/hgcapp/services-hedera/HapiApp2.0/settings.txt:ro
      - /opt/goliath/log4j2.xml:/opt/hgcapp/services-hedera/HapiApp2.0/log4j2.xml:ro
      - /opt/goliath/node-data/node5:/opt/hgcapp/services-hedera/HapiApp2.0/data
    ports:
      - "6005:6001/tcp"
      - "50215:50211/tcp"
    restart: unless-stopped
```

> The VPS node runs fine even if it’s not yet in the address book; it will fully join consensus only **after** the NodeCreate + activation window. HIP‑869 specifies the **activation at maintenance** step.

### 10.2 Submit **NodeCreate** (from your admin workstation)

Using the Hedera SDK (JS shown), build the `NodeCreateTransaction` with:

* `node_id` = 5, 6, 7
* `node_account_id` (unique accounts to receive fees/rewards)
* `service_endpoints` (gRPC ip/port from VPS), `gossip_endpoints`
* `grpc_certificate_hash` (SHA‑384 of PEM cert from the VPS)
* `admin_key` (the *node operator* key for future NodeUpdate)
* `min_stake` / `max_stake` (if you want staking/routing ready now)
* Optional `description` and `grpc_proxy_endpoints` if you front nodes behind Envoy.
  (These fields are defined in HIP‑869 and the `ServiceEndpoint` protobuf.)

```js
// package: @hashgraph/sdk (recent), run from a host that can reach your node gRPC
import {
  AccountId, Client, PrivateKey,
  NodeCreateTransaction, ServiceEndpoint
} from "@hashgraph/sdk";

const councilKey = PrivateKey.fromString(process.env.COUNCIL_KEY);
const nodeAdminKey = PrivateKey.generateED25519(); // operator’s admin key
const OPERATOR_ID = AccountId.fromString(process.env.OPERATOR_ID); // governance account for fees

// Map the four local nodes’ host ports
const nodes = {
  "127.0.0.1:50211": new AccountId(3),   // optional
  "127.0.0.1:50212": new AccountId(3),
  "127.0.0.1:50213": new AccountId(3),
  "127.0.0.1:50214": new AccountId(3),
};

const client = Client.forNetwork(nodes);
client.setOperator(OPERATOR_ID, councilKey);

// --- node 5 example ---
const svc = (ip, port) => new ServiceEndpoint().setIpAddressV4(ip).setPort(port);

const tx = await new NodeCreateTransaction()
  .setNodeId(5)
  .setNodeAccountId("0.0.8")
  .setAdminKey(nodeAdminKey.publicKey)         // node operator’s admin key
  .setGossipEndpoints([svc("A.B.C.D", 6005)])  // VPS public IP
  .setServiceEndpoints([svc("A.B.C.D", 50211)])
  .setGrpcCertificateHash(Buffer.from(process.env.NODE5_CERT_SHA384, "hex"))
  .setDescription("Goliath Node 5 - VPS-1")
  .setMinStake(1_000_000_000n)                 // tinybars
  .setMaxStake(100_000_000_000n)
  .freezeWith(client);

// Co-sign: node admin (for its admin fields) + council (governance)
const signedByAdmin = await tx.sign(nodeAdminKey);
const signedFully  = await signedByAdmin.sign(councilKey);
const resp = await signedFully.execute(client);
const receipt = await resp.getReceipt(client);
console.log("NodeCreate status:", receipt.status.toString());
```

> Field semantics and signature rules come from HIP‑869; `ServiceEndpoint` shape comes from the HAPI protobufs.

**Verify in Mirror REST** (it will reflect the on‑chain address book update immediately):

```bash
curl -s http://127.0.0.1:5551/api/v1/network/nodes | jq '.nodes[] | {node_id, node_account_id, service_endpoints, gossip_endpoints, min_stake, max_stake}'
```

Mirror REST’s `network/nodes` schema includes the fields above.

### 10.3 **Activate** the address‑book change (Stage‑1 DAB)

HIP‑869 Stage‑1 requires a **maintenance window** (a freeze/upgrade) to activate address‑book mutations in the consensus layer. You have two practical options:

* **(Recommended)** submit a short **FreezeTransaction** (`FREEZE_ONLY` or `FREEZE_UPGRADE` if you also push binary/config updates). After the scheduled time, nodes quiesce; then you restart nodes. This is the canonical method in Services.
* For a **private testnet**, you *can* do a **coordinated rolling restart** immediately after `NodeCreate` (all nodes down/up). This approximates the same activation step for your lab network.

> During “prepare/upgrade” the platform normally updates special files (address book `0.0.101/102`) as part of the freeze pipeline; this is why Stage‑1 defers activation to maintenance.

After activation, your VPS nodes 5–7 join gossip and start serving gRPC; users can **stake** to those node IDs and the mirror will expose them via REST.

---

## 11) Staking and rewards in Goliath

Hedera’s staking model lets accounts set `staked_node_id`, with rewards accruing on a periodic basis (mainnet specifics are in the docs; in your fork you can set reward params and stake caps per node in NodeCreate/Update). Programmatically, use the SDK’s `AccountCreate/Update` with `setStakedNodeId(nodeId)` and `setDeclineStakingReward(false)`; Mirror REST exposes account reward history.

---

## 12) What exactly changed vs. stock **local node**

* We **expanded** to *four* local nodes (`goliath-node1..4`) on one host by **overlaying** the stock compose. The pattern (multiple consensus services, each mapping `hostPort→container:50211`) follows the multi‑node compose used in the repo and also reflects the compose fragments you uploaded.
* We set **custom EVM metadata** for wallets and tooling via the **JSON‑RPC relay** (`CHAIN_ID=0x22c5`, **XCN** symbol, client/network labels). Relay envs are documented in the relay repository.
* We added an **Explorer** network config to point at your local Mirror REST.
* We introduced the **NodeCreate → maintenance activation** workflow, per HIP‑869 Stage‑1.

---

## 13) External node onboarding (summary you can give operators)

1. **Run one consensus node** container on a VPS (give them the compose snippet and port expectations).
2. Send you their **gRPC PEM** + public IPs/ports for **gossip** and **gRPC**; you compute (or ask them for) the **SHA‑384** of the PEM.
3. You submit **NodeCreate** (with your **council** key + their **admin** key).
4. Confirm the new entry appears in **Mirror REST** `/api/v1/network/nodes`.
5. Schedule a short **freeze window** (activation). After it completes, their node will gossip and serve traffic.
6. **Stakers** can now set `staked_node_id` to that node; rewards parameters are enforced by Services and visible in Mirror.

---

## 14) Quick troubleshooting

* **Mirror REST shows node but clients don’t connect** → you likely forgot the **activation** step; perform a short freeze/upgrade (or coordinated restart in a lab). HIP‑869 requires this in Stage‑1.
* **Relay returns chainId other than 0x22c5** → check the relay envs (`CHAIN_ID`, `NETWORK_NAME`, `NATIVE_CURRENCY_SYMBOL`) in `.env` and ensure your override is applied.
* **Explorer is empty** → ensure its `networks-config.json` points to `http://rest:5551/` and that Mirror REST is healthy.

---

## 15) One more UI nicety—Mirror REST check

Try this after the cluster is up:

```bash
# List nodes (see service_endpoints, gossip_endpoints, stake fields)
curl -s http://127.0.0.1:5551/api/v1/network/nodes | jq .
```

Mirror REST documents the endpoint & schema.

---

### Why this is compliant with HIP‑869

* You use **NodeCreate/Update/Delete** to maintain the address book (signed by **council** + node **admin** where required).
* You **activate** changes at the next **maintenance window** (freeze/upgrade), as HIP‑869’s acceptance criteria require for Stage‑1.
* Mirror node elements (importer/rest/web3) are on versions that **understand** the DAB changes and expose them via REST.

---

## Files you now have (ready to run)

* `/opt/goliath/.env` — provided above, matching your uploaded env (chain_id `0x22c5`, symbol `XCN`, image tags).
* `/opt/goliath/docker-compose.goliath.yml` — overlay that adds **four** local consensus nodes and points explorer to local REST.
* `/opt/goliath/explorer-networks.json` — to show **GOLIATH** in the explorer.
* `/opt/goliath/config.multinode.txt`, `/opt/goliath/settings.txt`, `/opt/goliath/log4j2.xml` — copy from repo defaults; no change needed to permit Node* or DAB.
* `/opt/goliath/tls/*` — self‑signed PEMs for local nodes (you’ll do the same per VPS 5–7).

---

## Start commands (recap)

```bash
# 1) Base + overlay
cd /opt/goliath/src/hiero-local-node
docker compose -f docker-compose.yml -f /opt/goliath/docker-compose.goliath.yml up -d

# 2) Smoke tests
curl -s http://127.0.0.1:5551/api/v1/network/nodes | jq '.nodes | length'   # should be 4

# 3) Onboard node5..7 with NodeCreate (JS sample above), then ACTIVATE (freeze)

# 4) After activation, check again
curl -s http://127.0.0.1:5551/api/v1/network/nodes | jq '.nodes | length'   # should be 7
```

---

### References you can keep open

* **HIP‑869 (Dynamic Address Book)** — spec, fields, signatures, activation semantics.
* **Maintenance/freeze** — how upgrades are orchestrated (Stage‑1 activation).
* **HAPI `ServiceEndpoint` protobuf** — exact structure used in Node*.
* **Mirror Node REST `network/nodes`** — verify DAB entries.
* **Hiero Local Node repo** — compose files and environment/bootstraps you are extending with the overlay here.
* **Hedera JSON‑RPC Relay** — environment variables (chain id, network name, symbol).

---

#### Notes & assumptions

* The `.env` you uploaded sets **exact tags**; keeping them avoids drift and they are new enough for HIP‑869. If you later move Services to **0.67+**, the flow here remains valid (HIP‑869 landed earlier).
* This answer deliberately **reuses** Hiero Local Node’s compose wiring for Mirror/Relay/MinIO/Envoy instead of rewriting it, which minimizes surprises and stays aligned with the docs.
* Stage‑1 DAB means **activation at maintenance**; if you skip it, mirror will show NodeCreate but consensus won’t route to the new peers yet—this is by design.

If you want, I can also provide a **single‑service compose** for the VPS nodes (5–7) and a **shell script** that computes their `grpc_certificate_hash` and outputs a **ready‑to‑paste** `NodeCreate` JSON for your SDK client.
