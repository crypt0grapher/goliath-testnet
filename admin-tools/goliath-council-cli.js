#!/usr/bin/env node

/**
 * Goliath Testnet Council CLI
 * Command-line interface for council governance operations
 */

const { Command } = require('commander');
const GoliathCouncilGovernance = require('./council-governance');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const chalk = require('chalk');
const Table = require('cli-table3');

// Load environment configuration
require('dotenv').config({ path: path.join(__dirname, '../.env.goliath') });

const program = new Command();

// CLI Configuration
program
    .name('goliath-council')
    .description('Goliath Testnet Council Governance CLI')
    .version('1.0.0');

// Initialize governance instance
let governance;

function initGovernance() {
    const config = {
        networkNodes: [
            { host: process.env.COORDINATOR_IP || '10.10.1.1', port: 50211, accountId: 4 },
            { host: process.env.COORDINATOR_IP || '10.10.1.1', port: 50212, accountId: 5 },
            { host: process.env.COORDINATOR_IP || '10.10.1.1', port: 50213, accountId: 6 },
            { host: process.env.COORDINATOR_IP || '10.10.1.1', port: 50214, accountId: 7 }
        ],
        operator: {
            accountId: process.env.COUNCIL_OPERATOR_ACCOUNT || '0.0.2',
            privateKey: process.env.COUNCIL_OPERATOR_KEY
        },
        mirrorNodeUrl: process.env.MIRROR_NODE_URL || 'http://10.10.1.1:5551',
        councilThreshold: parseInt(process.env.COUNCIL_APPROVAL_THRESHOLD) || 3,
        councilMembers: [
            {
                name: 'Council Member 1',
                email: 'council1@goliath.network',
                publicKey: process.env.COUNCIL_MEMBER_1_PUBLIC_KEY
            },
            {
                name: 'Council Member 2',
                email: 'council2@goliath.network',
                publicKey: process.env.COUNCIL_MEMBER_2_PUBLIC_KEY
            },
            {
                name: 'Council Member 3',
                email: 'council3@goliath.network',
                publicKey: process.env.COUNCIL_MEMBER_3_PUBLIC_KEY
            },
            {
                name: 'Council Member 4',
                email: 'council4@goliath.network',
                publicKey: process.env.COUNCIL_MEMBER_4_PUBLIC_KEY
            }
        ]
    };

    governance = new GoliathCouncilGovernance(config);
}

// === Application Management Commands ===

program
    .command('application')
    .description('Manage validator applications')
    .action(() => {
        console.log('Use subcommands: process, vote, list, view');
    });

program
    .command('application:process <file>')
    .description('Process a new validator application')
    .action(async (file) => {
        try {
            initGovernance();
            const application = JSON.parse(fs.readFileSync(file, 'utf8'));
            const record = await governance.processValidatorApplication(application);

            console.log(chalk.green('✓ Application processed successfully'));
            console.log(chalk.cyan(`Application ID: ${record.applicationId}`));
            console.log(chalk.cyan(`Status: ${record.status}`));
            console.log(chalk.yellow('Awaiting council votes...'));
        } catch (error) {
            console.error(chalk.red(`✗ Error: ${error.message}`));
            process.exit(1);
        }
    });

program
    .command('application:vote <applicationId>')
    .description('Vote on a validator application')
    .option('-m, --member <id>', 'Council member ID', '1')
    .option('-a, --approve', 'Approve the application')
    .option('-r, --reject', 'Reject the application')
    .option('--reason <reason>', 'Reason for decision')
    .action(async (applicationId, options) => {
        try {
            initGovernance();

            if (!options.approve && !options.reject) {
                console.error(chalk.red('Please specify --approve or --reject'));
                process.exit(1);
            }

            const record = await governance.voteOnApplication(
                applicationId,
                options.member,
                options.approve ? true : false,
                options.reason || ''
            );

            console.log(chalk.green('✓ Vote recorded'));
            console.log(chalk.cyan(`Application Status: ${record.status}`));
            console.log(chalk.cyan(`Votes: ${record.councilVotes.length}`));

            const approvals = record.councilVotes.filter(v => v.approve).length;
            const rejections = record.councilVotes.filter(v => !v.approve).length;
            console.log(chalk.green(`Approvals: ${approvals}`));
            console.log(chalk.red(`Rejections: ${rejections}`));

        } catch (error) {
            console.error(chalk.red(`✗ Error: ${error.message}`));
            process.exit(1);
        }
    });

program
    .command('application:list')
    .description('List all validator applications')
    .option('-s, --status <status>', 'Filter by status')
    .action(() => {
        try {
            const recordsDir = path.join(__dirname, 'approval-records');
            const files = fs.readdirSync(recordsDir);

            const table = new Table({
                head: ['Application ID', 'Organization', 'Status', 'Votes', 'Date'],
                colWidths: [20, 30, 20, 10, 20]
            });

            files.forEach(file => {
                const record = JSON.parse(fs.readFileSync(path.join(recordsDir, file), 'utf8'));
                if (!options.status || record.status === options.status) {
                    table.push([
                        record.applicationId.substring(0, 16) + '...',
                        record.applicant.organization,
                        record.status,
                        record.councilVotes.length,
                        new Date(record.timestamp).toLocaleDateString()
                    ]);
                }
            });

            console.log(table.toString());
        } catch (error) {
            console.error(chalk.red(`✗ Error: ${error.message}`));
            process.exit(1);
        }
    });

// === Node Management Commands ===

program
    .command('node')
    .description('Manage validator nodes')
    .action(() => {
        console.log('Use subcommands: list, create, update, delete, monitor');
    });

program
    .command('node:list')
    .description('List all network nodes')
    .action(async () => {
        try {
            initGovernance();
            const nodes = await governance.queryNetworkNodes();

            const table = new Table({
                head: ['Node ID', 'Account ID', 'Stake', 'Min/Max Stake', 'Status'],
                colWidths: [10, 15, 15, 25, 15]
            });

            nodes.forEach(node => {
                table.push([
                    node.node_id,
                    node.node_account_id,
                    node.stake || '0',
                    `${node.min_stake}/${node.max_stake}`,
                    node.status || 'ACTIVE'
                ]);
            });

            console.log(chalk.cyan(`Total Nodes: ${nodes.length}`));
            console.log(table.toString());

        } catch (error) {
            console.error(chalk.red(`✗ Error: ${error.message}`));
            process.exit(1);
        }
    });

program
    .command('node:create <applicationId>')
    .description('Create a new validator node from approved application')
    .action(async (applicationId) => {
        try {
            initGovernance();
            const record = governance.loadApprovalRecord(applicationId);

            if (record.status !== 'APPROVED') {
                throw new Error('Application must be approved before creating node');
            }

            const result = await governance.createValidatorNode(record);
            console.log(chalk.green('✓ Node creation transaction prepared'));
            console.log(chalk.cyan(`Node ID: ${result.nodeId}`));
            console.log(chalk.cyan(`Account ID: ${result.nodeAccountId}`));
            console.log(chalk.cyan(`Transaction File: ${result.transactionFile}`));
            console.log(chalk.yellow('Transaction requires council signatures'));

        } catch (error) {
            console.error(chalk.red(`✗ Error: ${error.message}`));
            process.exit(1);
        }
    });

program
    .command('node:update <nodeId>')
    .description('Update an existing validator node')
    .option('--description <desc>', 'Update description')
    .option('--min-stake <amount>', 'Update minimum stake')
    .option('--max-stake <amount>', 'Update maximum stake')
    .option('--cert-hash <hash>', 'Update certificate hash')
    .action(async (nodeId, options) => {
        try {
            initGovernance();

            const updates = {};
            if (options.description) updates.description = options.description;
            if (options.minStake) updates.minStake = BigInt(options.minStake);
            if (options.maxStake) updates.maxStake = BigInt(options.maxStake);
            if (options.certHash) updates.certificateHash = options.certHash;

            const txFile = await governance.updateValidatorNode(nodeId, updates);
            console.log(chalk.green('✓ Node update transaction prepared'));
            console.log(chalk.cyan(`Transaction File: ${txFile}`));
            console.log(chalk.yellow('Transaction requires council signatures'));

        } catch (error) {
            console.error(chalk.red(`✗ Error: ${error.message}`));
            process.exit(1);
        }
    });

program
    .command('node:delete <nodeId>')
    .description('Remove a validator node from the network')
    .option('--reason <reason>', 'Reason for removal', 'Council decision')
    .action(async (nodeId, options) => {
        try {
            initGovernance();

            // Confirm deletion
            const rl = readline.createInterface({
                input: process.stdin,
                output: process.stdout
            });

            rl.question(chalk.red(`Are you sure you want to remove node ${nodeId}? (yes/no): `), async (answer) => {
                if (answer.toLowerCase() === 'yes') {
                    const txFile = await governance.removeValidatorNode(nodeId, options.reason);
                    console.log(chalk.green('✓ Node deletion transaction prepared'));
                    console.log(chalk.cyan(`Transaction File: ${txFile}`));
                    console.log(chalk.yellow('Transaction requires council signatures'));
                } else {
                    console.log(chalk.yellow('Deletion cancelled'));
                }
                rl.close();
            });

        } catch (error) {
            console.error(chalk.red(`✗ Error: ${error.message}`));
            process.exit(1);
        }
    });

program
    .command('node:monitor <nodeId>')
    .description('Monitor validator node performance')
    .action(async (nodeId) => {
        try {
            initGovernance();
            const report = await governance.monitorValidatorPerformance(nodeId);

            console.log(chalk.cyan(`\n=== Node ${nodeId} Performance Report ===`));
            console.log(chalk.white(`Timestamp: ${report.timestamp}`));
            console.log(chalk.white(`Status: ${
                report.status === 'HEALTHY' ? chalk.green(report.status) :
                report.status === 'WARNING' ? chalk.yellow(report.status) :
                chalk.red(report.status)
            }`));
            console.log(chalk.white(`Performance Score: ${(report.score * 100).toFixed(2)}%`));
            console.log(chalk.white(`\nMetrics:`));
            console.log(`  Uptime: ${report.metrics.uptime}%`);
            console.log(`  Consensus Participation: ${report.metrics.consensusParticipation}%`);
            console.log(`  Message Latency: ${report.metrics.messageLatency}ms`);
            console.log(`  Transactions Processed: ${report.metrics.transactionsProcessed.toLocaleString()}`);

        } catch (error) {
            console.error(chalk.red(`✗ Error: ${error.message}`));
            process.exit(1);
        }
    });

// === Transaction Management Commands ===

program
    .command('transaction')
    .description('Manage pending transactions')
    .action(() => {
        console.log('Use subcommands: sign, execute, list');
    });

program
    .command('transaction:sign <txFile>')
    .description('Sign a pending transaction')
    .option('-k, --key <privateKey>', 'Council member private key')
    .action(async (txFile, options) => {
        try {
            initGovernance();

            if (!options.key) {
                console.error(chalk.red('Private key required (--key)'));
                process.exit(1);
            }

            const result = await governance.signTransaction(txFile, options.key);
            console.log(chalk.green('✓ Transaction signed'));
            console.log(chalk.cyan(`Signed File: ${result.file}`));

            if (result.ready) {
                console.log(chalk.green('✓ Transaction has enough signatures and is ready for execution'));
            } else {
                console.log(chalk.yellow('⚠ Transaction needs more signatures'));
            }

        } catch (error) {
            console.error(chalk.red(`✗ Error: ${error.message}`));
            process.exit(1);
        }
    });

program
    .command('transaction:execute <txFile>')
    .description('Execute a fully signed transaction')
    .action(async (txFile) => {
        try {
            initGovernance();
            const receipt = await governance.executeSignedTransaction(txFile);

            console.log(chalk.green('✓ Transaction executed successfully'));
            console.log(chalk.cyan(`Status: ${receipt.status.toString()}`));
            if (receipt.nodeId) {
                console.log(chalk.cyan(`Node ID: ${receipt.nodeId}`));
            }

        } catch (error) {
            console.error(chalk.red(`✗ Error: ${error.message}`));
            process.exit(1);
        }
    });

program
    .command('transaction:list')
    .description('List pending transactions')
    .action(() => {
        try {
            const txDir = path.join(__dirname, 'pending-transactions');
            const files = fs.readdirSync(txDir);

            const table = new Table({
                head: ['File', 'Type', 'Created', 'Size'],
                colWidths: [40, 20, 20, 10]
            });

            files.forEach(file => {
                const stats = fs.statSync(path.join(txDir, file));
                const type = file.includes('create') ? 'NodeCreate' :
                           file.includes('update') ? 'NodeUpdate' :
                           file.includes('delete') ? 'NodeDelete' : 'Unknown';

                table.push([
                    file,
                    type,
                    new Date(stats.mtime).toLocaleDateString(),
                    `${stats.size} bytes`
                ]);
            });

            console.log(chalk.cyan(`Total Pending Transactions: ${files.length}`));
            console.log(table.toString());

        } catch (error) {
            console.error(chalk.red(`✗ Error: ${error.message}`));
            process.exit(1);
        }
    });

// === Stake Management Commands ===

program
    .command('stake:rewards')
    .description('View and manage stake rewards')
    .action(async () => {
        try {
            initGovernance();
            const rewards = await governance.manageStakeRewards();

            const table = new Table({
                head: ['Account ID', 'Node ID', 'Staked Amount', 'Reward Amount', 'Period'],
                colWidths: [15, 10, 20, 20, 15]
            });

            let totalRewards = 0;
            rewards.forEach(reward => {
                table.push([
                    reward.accountId,
                    reward.stakedNodeId,
                    `${reward.stakedAmount.toLocaleString()} XCN`,
                    `${reward.rewardAmount.toLocaleString()} XCN`,
                    reward.period
                ]);
                totalRewards += reward.rewardAmount;
            });

            console.log(chalk.cyan('=== Stake Rewards Report ==='));
            console.log(table.toString());
            console.log(chalk.green(`Total Rewards: ${totalRewards.toLocaleString()} XCN`));

        } catch (error) {
            console.error(chalk.red(`✗ Error: ${error.message}`));
            process.exit(1);
        }
    });

// === Emergency Commands ===

program
    .command('emergency:pause')
    .description('Initiate emergency network pause (requires all council members)')
    .option('--reason <reason>', 'Reason for emergency pause')
    .action(async (options) => {
        try {
            initGovernance();

            if (!options.reason) {
                console.error(chalk.red('Reason required for emergency pause'));
                process.exit(1);
            }

            // Double confirmation
            const rl = readline.createInterface({
                input: process.stdin,
                output: process.stdout
            });

            rl.question(chalk.red('⚠️  WARNING: This will pause the entire network. Continue? (yes/no): '), async (answer) => {
                if (answer.toLowerCase() === 'yes') {
                    rl.question(chalk.red('Type "EMERGENCY PAUSE" to confirm: '), async (confirm) => {
                        if (confirm === 'EMERGENCY PAUSE') {
                            const txFile = await governance.emergencyPause(options.reason);
                            console.log(chalk.red('🚨 EMERGENCY PAUSE INITIATED'));
                            console.log(chalk.cyan(`Transaction File: ${txFile}`));
                            console.log(chalk.yellow('Requires ALL council members to sign'));
                        } else {
                            console.log(chalk.yellow('Emergency pause cancelled'));
                        }
                        rl.close();
                    });
                } else {
                    console.log(chalk.yellow('Emergency pause cancelled'));
                    rl.close();
                }
            });

        } catch (error) {
            console.error(chalk.red(`✗ Error: ${error.message}`));
            process.exit(1);
        }
    });

// === Utility Commands ===

program
    .command('init')
    .description('Initialize council governance directories')
    .action(() => {
        const dirs = [
            'approval-records',
            'pending-transactions',
            'executed-transactions',
            'emergency-transactions',
            'governance-logs'
        ];

        dirs.forEach(dir => {
            const dirPath = path.join(__dirname, dir);
            if (!fs.existsSync(dirPath)) {
                fs.mkdirSync(dirPath, { recursive: true });
                console.log(chalk.green(`✓ Created ${dir}/`));
            } else {
                console.log(chalk.yellow(`⚠ ${dir}/ already exists`));
            }
        });

        console.log(chalk.green('✓ Governance directories initialized'));
    });

program
    .command('status')
    .description('Show governance system status')
    .action(async () => {
        try {
            initGovernance();

            console.log(chalk.cyan('\n=== Goliath Testnet Governance Status ===\n'));

            // Network status
            const nodes = await governance.queryNetworkNodes();
            console.log(chalk.white(`Network Nodes: ${nodes.length}`));
            console.log(chalk.white(`Active Validators: ${nodes.filter(n => n.status === 'ACTIVE').length}`));

            // Council configuration
            console.log(chalk.white(`\nCouncil Members: ${governance.councilMembers.length}`));
            console.log(chalk.white(`Approval Threshold: ${governance.councilThreshold} of ${governance.councilMembers.length}`));

            // Pending items
            const pendingTxDir = path.join(__dirname, 'pending-transactions');
            const pendingTxs = fs.existsSync(pendingTxDir) ? fs.readdirSync(pendingTxDir).length : 0;
            console.log(chalk.white(`\nPending Transactions: ${pendingTxs}`));

            const recordsDir = path.join(__dirname, 'approval-records');
            if (fs.existsSync(recordsDir)) {
                const records = fs.readdirSync(recordsDir).map(f =>
                    JSON.parse(fs.readFileSync(path.join(recordsDir, f), 'utf8'))
                );
                const pending = records.filter(r => r.status === 'PENDING_APPROVAL').length;
                console.log(chalk.white(`Pending Applications: ${pending}`));
            }

            console.log(chalk.green('\n✓ System operational'));

        } catch (error) {
            console.error(chalk.red(`✗ Error: ${error.message}`));
            process.exit(1);
        }
    });

// Parse and execute commands
program.parse(process.argv);

// Show help if no command specified
if (!process.argv.slice(2).length) {
    program.outputHelp();
}