# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Hiero Local Node (formerly Hedera Local Node) is a TypeScript-based developer tool that enables running a complete local Hedera/Hiero blockchain network environment using Docker Compose orchestration. The project is branded as "Goliath testnet" with XCN as the native token symbol.

## Architecture

### State Machine Pattern
The application uses a finite state machine with the StateController orchestrating transitions between states:
- **Start flow**: InitState → StartState → NetworkPrepState → AccountCreationState → ResourceCreationState → CleanUpState → AttachState
- **Restart flow**: CleanUpState → StopState → [Start flow]
- States publish events (EventType.Finish, EventType.UnknownError) to trigger transitions

### Key Services
- **ServiceLocator** (`src/services/ServiceLocator.ts`): Dependency injection container
- **StateController** (`src/controller/StateController.ts`): Main state machine controller
- **DockerService** (`src/services/DockerService.ts`): Container orchestration
- **ClientService** (`src/services/ClientService.ts`): Hedera SDK client management

## Common Development Commands

### Build and Run
```bash
# Install dependencies
npm install

# Build TypeScript to JavaScript
npm run build

# Start the local network
npm run start
# Or with CLI
hedera start --accounts=10 --balance=10000

# Stop the network
npm run stop
# Or
hedera stop

# Restart the network
npm run restart
# Or
hedera restart

# Generate additional accounts
npm run generate-accounts
# Or
hedera generate-accounts 5
```

### Testing
```bash
# Run unit tests
npm test

# Run unit tests with coverage
npm run test:coverage

# Run smoke tests
npm run test:smoke

# Run specific test file
npm run test -- test/unit/controller/StateController.spec.ts
```

### Docker Operations
```bash
# Start with docker directly (no account creation)
docker compose up -d

# Multi-node configuration
docker compose -f docker-compose.multinode.yml up -d

# Clean everything
docker compose down -v && git clean -xfd && git reset --hard
```

## Network Endpoints

When the network is running:
- **Consensus Node**: `http://localhost:50211`
- **Mirror Node REST**: `http://localhost:5551`
- **Mirror Node GRPC**: `http://localhost:5600`
- **JSON-RPC Relay**: `http://localhost:7546`
- **WebSocket Relay**: `ws://localhost:8546`
- **Block Node**: `http://localhost:8080`
- **Mirror Explorer**: `http://localhost:8090`
- **Grafana**: `http://localhost:3000` (admin/admin)
- **Prometheus**: `http://localhost:9090`

## Configuration Files

### Environment Variables (`.env`)
- Docker image tags and versions
- Memory limits (PLATFORM_JAVA_HEAP_MIN/MAX, NETWORK_NODE_MEM_LIMIT, etc.)
- Custom branding (RELAY_CLIENT_VERSION, RELAY_NETWORK_NAME, RELAY_NATIVE_SYMBOL)
- Chain ID: 0x22c5 (8901)

### Docker Compose (`config.yaml`)
Main configuration defining all services including 4 network nodes, mirror node components, monitoring stack

### Initial Resources (`src/configuration/initialResources.json`)
Defines accounts, tokens, and files to auto-create on startup

### Node Configuration
- `compose-network/network-node/data/config/application.properties`: Consensus node settings
- `compose-network/network-node/data/config/bootstrap.properties`: Bootstrap configuration

## Account Types

The system generates three types of accounts:
1. **ECDSA accounts** - Standard Hedera accounts
2. **Alias ECDSA accounts** - MetaMask compatible, can be imported to wallets
3. **ED25519 accounts** - Traditional Hedera key algorithm

First 10 accounts of each type have predefined keys, additional accounts use random keys.

## State Machine States

- **InitState**: Docker validation, configuration setup
- **StartState**: Docker compose network startup
- **NetworkPrepState**: Fee schedule import, topic creation
- **AccountCreationState**: Generate test accounts
- **ResourceCreationState**: Create initial tokens/files from config
- **StopState**: Shutdown containers and cleanup
- **CleanUpState**: Revert configuration changes
- **RecoveryState**: Error recovery mechanisms
- **AttachState**: Attach to running containers

## CLI Options

```bash
hedera start [options]
  --accounts <n>        # Number of accounts to generate (default: 10)
  --balance <amount>    # Starting hbar balance
  --host <host>         # Override default host
  --dev                 # Enable dev mode (relaxed limits)
  --full               # Production-like environment
  --multinode          # Multi-node configuration
  --enable-block-node  # Enable block node
  --async              # Async account creation
  --network-tag        # Custom consensus node tag
  --mirror-tag         # Custom mirror node tag
  --relay-tag          # Custom JSON-RPC relay tag
  --workdir            # Working directory path
```

## Directory Structure

- `src/` - TypeScript source code
  - `controller/` - State machine controller
  - `services/` - Business logic services
  - `state/` - State implementations
  - `configuration/` - Config files and defaults
  - `utils/` - Utility functions
- `build/` - Compiled JavaScript output
- `compose-network/` - Docker compose configurations
  - `network-node/` - Consensus node config
  - `mirror-node/` - Mirror node config
  - `grafana/` - Monitoring dashboards
- `test/` - Test suites (unit, smoke, cypress)
- `network-logs/` - Runtime logs (created during execution)

## Key Implementation Files

- Entry point: `src/index.ts`
- State transitions: `src/data/StateData.ts`
- Account creation: `src/utils/AccountUtils.ts`
- Token operations: `src/utils/TokenUtils.ts`
- Docker operations: `src/services/DockerService.ts`
- Configuration management: `src/services/ConfigurationData.ts`

## Development Notes

- TypeScript strict mode is enabled
- Build output goes to `./build` directory
- Line length ~4,598 lines of TypeScript code
- Uses Observer pattern for state transitions
- Service Locator pattern for dependency injection
- Supports complex token configurations with custom fees
- Includes pre-commit hooks for linting
- Docker networks use `hedera-` prefix
- Minimum 16GB RAM required
- Docker needs 6 CPUs, 8GB memory allocation