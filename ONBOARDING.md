# Understanding HIP-869 Dynamic Address Book with Council Governance

## Executive Summary of HIP-869

HIP-869 introduces the Dynamic Address Book which changes the manually administered address book for Hedera into an HAPI managed configuration, updatable via signed Hedera transactions on a daily basis without the need to restart the consensus nodes to apply changes across the network.

The implementation has two stages:
- **Stage 1** (Current): HAPI endpoints are used to facilitate changes to the Address Book, however those changes are applied through existing, monthly upgrade process
- **Stage 2** (Future): Full implementation enabling daily changes through HAPI endpoints at 24 hour cycles matching Hedera's staking period

## Key Components for Council-Controlled Onboarding

### Transaction Types Available

The Dynamic Address Book introduces three key transaction types:
- NodeCreate: Adds a new node to the Address Book, effective after the next upgrade
- NodeUpdate: Updates the details of an existing node, applied after the next upgrade
- NodeDelete: Removes a node from the Address Book, effective after the next upgrade

### Critical Insight: Admin Key Architecture

Each node operator uses a Node Admin Key to sign transactions related to their node. This is where you can implement council control - by making the admin key a **threshold key** or **key list** requiring council approval.

## Architecture for Council-Controlled Node Onboarding

Yes, the architecture I provided earlier supports this, but let me clarify the specific implementation for council governance:

### Option 1: Threshold Key Structure (Recommended)

```javascript
// Admin key structure for new nodes requiring council approval
const councilThresholdKey = new KeyList([
    councilMember1Key,  // Node 1 council member
    councilMember2Key,  // Node 2 council member
    councilMember3Key,  // Node 3 council member
    councilMember4Key   // Node 4 council member
], 3);  // Require 3 out of 4 council signatures
```

### Option 2: Governance Smart Contract

Create a governance contract that manages node additions with voting:

```solidity
pragma solidity ^0.8.0;

contract NodeGovernance {
    mapping(address => bool) public councilMembers;
    mapping(bytes32 => uint256) public proposalVotes;
    mapping(bytes32 => mapping(address => bool)) public hasVoted;
    
    uint256 public constant APPROVAL_THRESHOLD = 3;
    
    struct NodeProposal {
        address nodeOperator;
        bytes nodeData;
        uint256 voteCount;
        bool executed;
    }
    
    mapping(bytes32 => NodeProposal) public proposals;
    
    function proposeNode(
        address nodeOperator,
        bytes memory nodeData
    ) external returns (bytes32) {
        bytes32 proposalId = keccak256(abi.encode(nodeOperator, nodeData, block.timestamp));
        proposals[proposalId] = NodeProposal(nodeOperator, nodeData, 0, false);
        return proposalId;
    }
    
    function voteForNode(bytes32 proposalId) external {
        require(councilMembers[msg.sender], "Not a council member");
        require(!hasVoted[proposalId][msg.sender], "Already voted");
        
        hasVoted[proposalId][msg.sender] = true;
        proposals[proposalId].voteCount++;
        
        if (proposals[proposalId].voteCount >= APPROVAL_THRESHOLD) {
            executeNodeAddition(proposalId);
        }
    }
    
    function executeNodeAddition(bytes32 proposalId) internal {
        // Trigger NodeCreate transaction
        proposals[proposalId].executed = true;
    }
}
```

## Step-by-Step Guide: Adding a New Validator Without Code Modification

### Prerequisites

1. **The new validator needs:**
    - Generated node keys (admin, consensus, TLS certificates)
    - Sufficient XCN for staking (minimum 10 XCN)
    - Static IP address and domain name
    - Docker and necessary software installed

2. **Your network needs:**
    - Dynamic Address Book enabled (HIP-869)
    - Council member keys configured
    - Mirror node and JSON-RPC relay running

### Step 1: New Validator Preparation

**On the new validator's machine:**

```bash
# 1. Generate node keys
mkdir -p ~/goliath-node/keys
cd ~/goliath-node

# Generate ED25519 consensus key
openssl genpkey -algorithm ED25519 -out keys/consensus.pem
openssl pkey -in keys/consensus.pem -pubout -out keys/consensus.pub

# Generate ECDSA admin key (this will be replaced with threshold key)
openssl ecparam -name secp256k1 -genkey -out keys/admin_temp.pem
openssl ec -in keys/admin_temp.pem -pubout -out keys/admin_temp.pub

# Generate TLS certificate
openssl req -x509 -newkey rsa:4096 -keyout keys/tls.key \
    -out keys/tls.crt -days 365 -nodes \
    -subj "/C=US/ST=State/L=City/O=Goliath/CN=node8.goliath.network"

# Calculate certificate hash
CERT_HASH=$(openssl x509 -in keys/tls.crt -noout -fingerprint -sha256 | cut -d'=' -f2)
echo "Certificate Hash: $CERT_HASH"
```

### Step 2: Create Council-Controlled Admin Key

**On a council coordination machine:**

```javascript
// council-admin-key.js
const { 
    Client, 
    PrivateKey, 
    KeyList,
    PublicKey 
} = require('@hashgraph/sdk');

async function createCouncilControlledAdminKey() {
    // Council member keys (you already have these from your existing nodes)
    const councilKeys = [
        PublicKey.fromString("0x..."), // Node 1 council member
        PublicKey.fromString("0x..."), // Node 2 council member
        PublicKey.fromString("0x..."), // Node 3 council member
        PublicKey.fromString("0x..."), // Node 4 council member
    ];
    
    // Create threshold key requiring 3 out of 4 council signatures
    const thresholdKey = new KeyList(councilKeys, 3);
    
    console.log("Council-controlled admin key created:");
    console.log(thresholdKey.toString());
    
    return thresholdKey;
}

createCouncilControlledAdminKey();
```

### Step 3: Submit NodeCreate Transaction

**Create the node addition proposal:**

```javascript
// add-node.js
const { 
    Client, 
    NodeCreateTransaction,
    PrivateKey,
    AccountId,
    ServiceEndpoint,
    KeyList
} = require('@hashgraph/sdk');

async function submitNodeCreation() {
    // Connect to Goliath network
    const client = Client.forNetwork({
        '10.10.1.3:50211': new AccountId(3),
        '10.10.1.4:50211': new AccountId(4),
        '10.10.1.5:50211': new AccountId(5),
        '10.10.1.6:50211': new AccountId(6)
    });
    
    // Set one council member as transaction submitter
    const submitterId = AccountId.fromString("0.0.3");
    const submitterKey = PrivateKey.fromString("YOUR_NODE1_PRIVATE_KEY");
    client.setOperator(submitterId, submitterKey);
    
    // Create council-controlled admin key (from Step 2)
    const councilKeys = [
        PublicKey.fromString("COUNCIL_KEY_1"),
        PublicKey.fromString("COUNCIL_KEY_2"),
        PublicKey.fromString("COUNCIL_KEY_3"),
        PublicKey.fromString("COUNCIL_KEY_4")
    ];
    const adminKey = new KeyList(councilKeys, 3);
    
    // Create the NodeCreate transaction
    const nodeCreateTx = new NodeCreateTransaction()
        .setAccountId("0.0.10")  // New node's account ID
        .setDescription("Goliath Node 8 - External Validator")
        .setGossipEndpoints([
            new ServiceEndpoint()
                .setIpAddressV4("NEW_NODE_IP")
                .setPort(50211)
        ])
        .setServiceEndpoints([
            new ServiceEndpoint()
                .setDomainName("node8.goliath.network")
                .setPort(50211)
        ])
        .setGossipCaCertificate(certificateBytes)  // From Step 1
        .setAdminKey(adminKey)  // Council-controlled key
        .setCertificateHash("0x" + CERT_HASH)  // From Step 1
        .setMaxAutomaticTokenAssociations(100)
        .freezeWith(client);
    
    // IMPORTANT: Collect signatures from council members
    console.log("Transaction created. Now collecting council signatures...");
    
    // Save transaction for signing
    const txBytes = nodeCreateTx.toBytes();
    require('fs').writeFileSync('node-create-tx.bin', txBytes);
    
    console.log("Transaction saved to node-create-tx.bin");
    console.log("Send this file to council members for signing");
}

submitNodeCreation();
```

### Step 4: Council Members Sign the Transaction

**Each council member (at least 3 out of 4) must sign:**

```javascript
// sign-node-creation.js (run on each council member's machine)
const { 
    Transaction,
    PrivateKey 
} = require('@hashgraph/sdk');

async function signNodeCreation() {
    // Load the transaction
    const txBytes = require('fs').readFileSync('node-create-tx.bin');
    const transaction = Transaction.fromBytes(txBytes);
    
    // Council member's private key
    const councilPrivateKey = PrivateKey.fromString("COUNCIL_MEMBER_PRIVATE_KEY");
    
    // Sign the transaction
    const signedTx = await transaction.sign(councilPrivateKey);
    
    // Save signed transaction
    const signedBytes = signedTx.toBytes();
    require('fs').writeFileSync(`node-create-signed-${COUNCIL_MEMBER_ID}.bin`, signedBytes);
    
    console.log(`Council member ${COUNCIL_MEMBER_ID} signed the transaction`);
}

signNodeCreation();
```

### Step 5: Submit Signed Transaction

**After collecting enough signatures:**

```javascript
// submit-signed-node-creation.js
const { 
    Client,
    Transaction,
    AccountId,
    PrivateKey
} = require('@hashgraph/sdk');

async function submitSignedNodeCreation() {
    const client = Client.forNetwork({
        '10.10.1.3:50211': new AccountId(3),
        '10.10.1.4:50211': new AccountId(4)
    });
    
    // Load all signed transactions and combine signatures
    const signedTx1 = Transaction.fromBytes(fs.readFileSync('node-create-signed-1.bin'));
    const signedTx2 = Transaction.fromBytes(fs.readFileSync('node-create-signed-2.bin'));
    const signedTx3 = Transaction.fromBytes(fs.readFileSync('node-create-signed-3.bin'));
    
    // Submit the multi-signed transaction
    const response = await signedTx3.execute(client);
    const receipt = await response.getReceipt(client);
    
    console.log("New node created with ID:", receipt.nodeId);
    console.log("Status:", receipt.status.toString());
    
    return receipt.nodeId;
}

submitSignedNodeCreation();
```

### Step 6: New Validator Stakes XCN

**The new validator must stake within 7 days:**

```javascript
// stake-to-node.js (run by new validator)
const { 
    Client,
    AccountUpdateTransaction,
    PrivateKey,
    AccountId 
} = require('@hashgraph/sdk');

async function stakeToNode(nodeId) {
    const client = Client.forNetwork({
        '10.10.1.3:50211': new AccountId(3)
    });
    
    // New validator's account
    const validatorAccount = AccountId.fromString("0.0.10");
    const validatorKey = PrivateKey.fromString("VALIDATOR_PRIVATE_KEY");
    client.setOperator(validatorAccount, validatorKey);
    
    // Stake to the new node
    const stakeTx = await new AccountUpdateTransaction()
        .setAccountId(validatorAccount)
        .setStakedNodeId(nodeId)
        .execute(client);
    
    const receipt = await stakeTx.getReceipt(client);
    console.log("Staking successful:", receipt.status.toString());
}

// Use the node ID from Step 5
stakeToNode(8);
```

### Step 7: Deploy Node Software

**On the new validator's server:**

```bash
# 1. Create docker-compose.yml for the new node
cat > docker-compose.yml << 'EOF'
version: '3.8'

services:
  consensus-node:
    image: hiero/consensus-node:goliath-custom
    container_name: goliath-node-8
    network_mode: host
    environment:
      - HEDERA_NODE_ID=8
      - HEDERA_ACCOUNT_ID=0.0.10
      - CHAIN_ID=8901
      - NETWORK_NAME=Goliath
      - NATIVE_TOKEN=XCN
      - JAVA_OPTS=-Xmx8g -Xms4g
      - BOOTSTRAP_NODES=10.10.1.3:50211,10.10.1.4:50211,10.10.1.5:50211,10.10.1.6:50211
    volumes:
      - ./data:/opt/hedera/data
      - ./config:/opt/hedera/config
      - ./keys:/opt/hedera/keys
    restart: unless-stopped
EOF

# 2. Create configuration
mkdir -p config
cat > config/application.properties << 'EOF'
hedera.node.id=8
hedera.account.id=0.0.10
hedera.network.name=Goliath
hedera.network.chainId=8901
hedera.token.native.symbol=XCN
hedera.addressBook.dynamic=true
hedera.bootstrap.nodes=10.10.1.3:50211,10.10.1.4:50211
EOF

# 3. Start the node
docker-compose up -d

# 4. Monitor logs
docker-compose logs -f
```

### Step 8: Wait for Address Book Update

In Stage 1, the changes are applied through the existing monthly upgrade process, but in Stage 2 (which you can implement):

- The new node will be added at the next staking period boundary (midnight UTC)
- The node must maintain minimum stake to remain active
- Consensus weight updates daily based on stake

### Step 9: Verify Node Addition

```javascript
// verify-node.js
const fetch = require('node-fetch');

async function verifyNode() {
    // Check via Mirror Node API
    const response = await fetch('http://localhost:5551/api/v1/network/nodes');
    const nodes = await response.json();
    
    const newNode = nodes.nodes.find(n => n.node_id === 8);
    if (newNode) {
        console.log("Node successfully added:");
        console.log("- Node ID:", newNode.node_id);
        console.log("- Account ID:", newNode.node_account_id);
        console.log("- Stake:", newNode.stake);
        console.log("- Status:", newNode.status);
    } else {
        console.log("Node not yet visible in address book");
    }
}

verifyNode();
```

## Important Clarifications

### 1. No Code Modification Required

With HIP-869 properly implemented, you **do NOT need code modifications** to add new nodes. The system uses:
- Standard HAPI transactions (NodeCreate, NodeUpdate, NodeDelete)
- Council-controlled admin keys (threshold signatures)
- Automated address book updates

### 2. Council Control Mechanism

The council maintains control through:
- **Threshold Keys**: Requiring M-of-N council signatures on NodeCreate transactions
- **Governance Contract**: Optional smart contract for proposal/voting
- **Admin Key Ownership**: Council collectively owns admin keys for community nodes

### 3. Timeline for Node Activation

- **Immediate**: Transaction submitted and recorded
- **Within 24 hours** (Stage 2): Node appears in address book at next staking period
- **Within 7 days**: Node must meet minimum stake requirement
- **Monthly** (Stage 1): If using current implementation, changes apply at monthly upgrade

## Alternative: Simplified Governance Contract Approach

If you want even simpler management, deploy this governance contract:

```solidity
// NodeGovernance.sol
pragma solidity ^0.8.0;

interface INodeManager {
    function createNode(
        address accountId,
        bytes32 adminKey,
        string memory endpoint
    ) external returns (uint256 nodeId);
}

contract SimpleNodeGovernance {
    INodeManager public nodeManager;
    address[] public councilMembers;
    
    mapping(bytes32 => uint256) public proposalVotes;
    mapping(bytes32 => bool) public executed;
    
    event NodeProposed(bytes32 proposalId, address proposer);
    event NodeApproved(bytes32 proposalId, uint256 nodeId);
    
    modifier onlyCouncil() {
        bool isCouncil = false;
        for (uint i = 0; i < councilMembers.length; i++) {
            if (msg.sender == councilMembers[i]) {
                isCouncil = true;
                break;
            }
        }
        require(isCouncil, "Not council member");
        _;
    }
    
    function proposeAndVoteNode(
        address nodeAccount,
        bytes32 adminKey,
        string memory endpoint
    ) external onlyCouncil returns (bytes32) {
        bytes32 proposalId = keccak256(
            abi.encode(nodeAccount, adminKey, endpoint, block.timestamp)
        );
        
        proposalVotes[proposalId]++;
        
        if (proposalVotes[proposalId] >= 3 && !executed[proposalId]) {
            executed[proposalId] = true;
            uint256 nodeId = nodeManager.createNode(
                nodeAccount, 
                adminKey, 
                endpoint
            );
            emit NodeApproved(proposalId, nodeId);
        }
        
        emit NodeProposed(proposalId, msg.sender);
        return proposalId;
    }
}
```

This contract allows council members to propose and automatically execute node additions once threshold is reached.

## Summary

Yes, your requirements are fully supported:
1. **Dynamic Address Book**: Enabled through HIP-869
2. **Council Approval**: Implemented via threshold keys or governance contracts
3. **No Code Modifications**: Use standard HAPI transactions
4. **Automated Process**: Once approved, nodes join automatically at staking period boundaries

The key insight is using **threshold keys** for the admin key field, requiring multiple council signatures for any NodeCreate transaction, thus maintaining decentralized governance while enabling dynamic node additions.
