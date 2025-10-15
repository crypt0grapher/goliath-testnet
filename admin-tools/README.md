# Goliath Testnet Admin Tools

Administrative tools for managing the Goliath Testnet through council governance.

## Overview

The Goliath Admin Tools provide a comprehensive suite for council members to manage the permissioned public blockchain network, including:

- Validator application processing and voting
- Node creation, update, and removal
- Transaction signing and execution
- Stake reward management
- Network monitoring and emergency controls

## Installation

```bash
cd admin-tools
npm install
npm link  # Optional: install CLI globally
```

## Setup

1. Initialize the governance directories:
```bash
./goliath-council-cli.js init
```

2. Configure environment variables:
```bash
cp ../.env.goliath .env
# Edit .env with your council keys
```

3. Verify setup:
```bash
./goliath-council-cli.js status
```

## Usage

### Application Management

#### Process New Validator Application
```bash
./goliath-council-cli.js application:process validator-application.json
```

#### Vote on Application
```bash
# Approve
./goliath-council-cli.js application:vote <applicationId> --member 1 --approve --reason "Meets all requirements"

# Reject
./goliath-council-cli.js application:vote <applicationId> --member 1 --reject --reason "Insufficient stake"
```

#### List Applications
```bash
./goliath-council-cli.js application:list
./goliath-council-cli.js application:list --status PENDING_APPROVAL
```

### Node Management

#### List Network Nodes
```bash
./goliath-council-cli.js node:list
```

#### Create Node from Approved Application
```bash
./goliath-council-cli.js node:create <applicationId>
```

#### Update Node
```bash
./goliath-council-cli.js node:update 8 --min-stake 20000 --max-stake 5000000
```

#### Remove Node
```bash
./goliath-council-cli.js node:delete 8 --reason "Violation of network rules"
```

#### Monitor Node Performance
```bash
./goliath-council-cli.js node:monitor 8
```

### Transaction Management

#### Sign Transaction
```bash
./goliath-council-cli.js transaction:sign node-create-8.bin --key <PRIVATE_KEY>
```

#### Execute Signed Transaction
```bash
./goliath-council-cli.js transaction:execute node-create-8-signed.bin
```

#### List Pending Transactions
```bash
./goliath-council-cli.js transaction:list
```

### Stake Management

#### View Stake Rewards
```bash
./goliath-council-cli.js stake:rewards
```

### Emergency Operations

#### Emergency Network Pause
```bash
./goliath-council-cli.js emergency:pause --reason "Critical security issue detected"
```

## Application Format

Validator applications must follow this JSON format:

```json
{
  "validator_info": {
    "organization": "Example Validator Corp",
    "contact_email": "validator@example.com",
    "contact_telegram": "@validator_handle",
    "website": "https://example-validator.com"
  },
  "technical_specs": {
    "server_location": "New York, USA",
    "server_provider": "AWS",
    "cpu": "64 cores",
    "ram": "128GB",
    "storage": "2TB NVMe",
    "bandwidth": "10Gbps",
    "static_ip": "54.123.456.789",
    "gossip_port": 6008,
    "grpc_port": 50218
  },
  "certificates": {
    "grpc_cert_hash": "abc123...",
    "consensus_public_key": "0x..."
  },
  "stakeCommitment": {
    "initial_stake_xcn": 50000,
    "wallet_address": "0.0.1234",
    "proof_of_funds_tx": "0x..."
  }
}
```

## Directory Structure

After initialization, the following directories are created:

```
admin-tools/
├── approval-records/       # Validator application records
├── pending-transactions/   # Transactions awaiting signatures
├── executed-transactions/  # Completed transactions
├── emergency-transactions/ # Emergency operations
└── governance-logs/        # Governance action logs
```

## Council Operations Workflow

### 1. New Validator Onboarding

```bash
# Step 1: Process application
./goliath-council-cli.js application:process new-validator.json

# Step 2: Council members vote (requires 3 of 4 approvals)
./goliath-council-cli.js application:vote ABC123 --member 1 --approve
./goliath-council-cli.js application:vote ABC123 --member 2 --approve
./goliath-council-cli.js application:vote ABC123 --member 3 --approve

# Step 3: Create node (auto-triggered after approval threshold)
# This generates a transaction file

# Step 4: Council members sign transaction
./goliath-council-cli.js transaction:sign node-create-8.bin --key MEMBER_1_KEY
./goliath-council-cli.js transaction:sign node-create-8-signed-1.bin --key MEMBER_2_KEY
./goliath-council-cli.js transaction:sign node-create-8-signed-2.bin --key MEMBER_3_KEY

# Step 5: Execute transaction
./goliath-council-cli.js transaction:execute node-create-8-signed-3.bin
```

### 2. Node Update

```bash
# Step 1: Create update transaction
./goliath-council-cli.js node:update 8 --min-stake 50000

# Step 2: Collect signatures (same as above)

# Step 3: Execute
./goliath-council-cli.js transaction:execute node-update-8-signed.bin
```

### 3. Emergency Response

```bash
# Requires ALL council members
./goliath-council-cli.js emergency:pause --reason "Critical vulnerability CVE-2025-XXXX"

# Each council member must sign
./goliath-council-cli.js transaction:sign emergency-freeze.bin --key MEMBER_1_KEY
./goliath-council-cli.js transaction:sign emergency-freeze.bin --key MEMBER_2_KEY
./goliath-council-cli.js transaction:sign emergency-freeze.bin --key MEMBER_3_KEY
./goliath-council-cli.js transaction:sign emergency-freeze.bin --key MEMBER_4_KEY

# Execute when all signatures collected
./goliath-council-cli.js transaction:execute emergency-freeze-signed.bin
```

## Security Considerations

1. **Private Key Management**
   - Never commit private keys to version control
   - Use environment variables or secure key management systems
   - Consider hardware security modules (HSM) for production

2. **Multi-Signature Requirements**
   - Node operations require 3 of 4 council signatures
   - Emergency operations require ALL council signatures
   - Signatures cannot be revoked once submitted

3. **Audit Trail**
   - All governance actions are logged
   - Transaction history is preserved
   - Application records are immutable

## Environment Variables

Required environment variables in `.env`:

```env
# Network Configuration
COORDINATOR_IP=10.10.1.1
MIRROR_NODE_URL=http://10.10.1.1:5551

# Council Configuration
COUNCIL_OPERATOR_ACCOUNT=0.0.2
COUNCIL_OPERATOR_KEY=302e...
COUNCIL_APPROVAL_THRESHOLD=3

# Council Member Public Keys
COUNCIL_MEMBER_1_PUBLIC_KEY=302a...
COUNCIL_MEMBER_2_PUBLIC_KEY=302a...
COUNCIL_MEMBER_3_PUBLIC_KEY=302a...
COUNCIL_MEMBER_4_PUBLIC_KEY=302a...
```

## Troubleshooting

### Transaction Fails to Execute
- Verify sufficient signatures collected
- Check network connectivity
- Ensure operator account has sufficient balance

### Application Processing Errors
- Validate JSON format
- Verify certificate hash format (hex string)
- Check stake commitment proof

### Node Not Appearing After Creation
- Wait for next maintenance window (Stage 1)
- Verify transaction executed successfully
- Check mirror node API for updates

## Support

- Technical Issues: support@goliath-testnet.org
- Council Coordination: council@goliath-testnet.org
- Documentation: https://docs.goliath-testnet.org

## License

Apache-2.0