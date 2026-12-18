#!/usr/bin/env node
// Runs a throwaway PostgreSQL server for development and tests, without Docker.
//
//   npm run db:local start   # create (first time) and start the server, then create the databases
//   npm run db:local stop
//   npm run db:local reset   # stop and delete all local data
//   npm run db:local status
//
// Uses the PostgreSQL binaries found on PATH, in PG_BIN, or under /usr/lib/postgresql/<version>/bin.
// Data lives in .pgdata/ (ignored by git). Port: PGPORT or 5432.
// When run as root (as in some containers), the server runs as the OS user in FEFA_PG_OS_USER
// (default "postgres"), because PostgreSQL refuses to run as root.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const dataDir = path.resolve(process.env.FEFA_PGDATA ?? path.join(root, '.pgdata'));
const port = process.env.PGPORT ?? '5432';
const user = 'fefa';
const databases = ['fefa', 'fefa_test'];
const isRoot = process.getuid?.() === 0;
const osUser = process.env.FEFA_PG_OS_USER ?? 'postgres';

function findBinDir() {
	if (process.env.PG_BIN) return process.env.PG_BIN;
	const onPath = spawnSync('sh', ['-c', 'command -v pg_ctl'], { encoding: 'utf8' }).stdout.trim();
	if (onPath) return path.dirname(onPath);
	const base = '/usr/lib/postgresql';
	if (fs.existsSync(base)) {
		const versions = fs.readdirSync(base).sort((a, b) => Number(b) - Number(a));
		for (const v of versions) {
			const dir = path.join(base, v, 'bin');
			if (fs.existsSync(path.join(dir, 'pg_ctl'))) return dir;
		}
	}
	throw new Error('PostgreSQL binaries not found. Install PostgreSQL 16+ or set PG_BIN.');
}

const bin = findBinDir();

function run(cmd, args, opts = {}) {
	const full = path.join(bin, cmd);
	const [file, argv] = isRoot ? ['runuser', ['-u', osUser, '--', full, ...args]] : [full, args];
	return execFileSync(file, argv, { stdio: 'inherit', ...opts });
}

function isRunning() {
	const full = path.join(bin, 'pg_ctl');
	const [file, argv] = isRoot
		? ['runuser', ['-u', osUser, '--', full, 'status', '-D', dataDir]]
		: [full, ['status', '-D', dataDir]];
	return spawnSync(file, argv, { stdio: 'ignore' }).status === 0;
}

function init() {
	if (fs.existsSync(path.join(dataDir, 'PG_VERSION'))) return;
	fs.mkdirSync(dataDir, { recursive: true });
	if (isRoot) execFileSync('chown', ['-R', osUser, dataDir]);
	run('initdb', ['-D', dataDir, '-U', user, '--auth=trust', '-E', 'UTF8', '--locale=C.UTF-8']);
}

function start() {
	init();
	if (!isRunning()) {
		run('pg_ctl', [
			'start',
			'-D',
			dataDir,
			'-w',
			'-l',
			path.join(dataDir, 'server.log'),
			'-o',
			`-p ${port} -k /tmp -c listen_addresses=localhost`
		]);
	}
	for (const db of databases) {
		const exists = spawnSync(
			path.join(bin, 'psql'),
			['-h', 'localhost', '-p', port, '-U', user, '-d', 'postgres', '-tAc', `select 1 from pg_database where datname='${db}'`],
			{ encoding: 'utf8' }
		).stdout.trim();
		if (exists !== '1') run('createdb', ['-h', 'localhost', '-p', port, '-U', user, db]);
	}
	console.log(`PostgreSQL running on localhost:${port}`);
	console.log(`  DATABASE_URL=postgres://${user}@localhost:${port}/fefa`);
	console.log(`  TEST_DATABASE_URL=postgres://${user}@localhost:${port}/fefa_test`);
}

function stop() {
	if (isRunning()) run('pg_ctl', ['stop', '-D', dataDir, '-m', 'fast']);
}

const command = process.argv[2] ?? 'start';
if (command === 'start') start();
else if (command === 'stop') stop();
else if (command === 'status') console.log(isRunning() ? 'running' : 'stopped');
else if (command === 'reset') {
	stop();
	fs.rmSync(dataDir, { recursive: true, force: true });
	console.log('Local database removed.');
} else {
	console.error(`Unknown command: ${command}`);
	process.exit(1);
}
