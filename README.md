# Mine Offline Mode Migration

A simple utility for migrating a Minecraft world from **online-mode UUIDs** to **offline-mode UUIDs**. The script automatically generates offline UUIDs, updates references in supported text files, and renames files/directories containing player UUIDs.

## Requirements

* Node.js 18+
* A Minecraft server directory containing:

  * `world/`
  * `usercache.json`

## Installation

Install TypeScript and ts-node:

```bash
npm install
npm install -D typescript ts-node @types/node
```

## Usage

Place `migrate.ts` in your server root directory:

```text
server/
├── migrate.ts
├── usercache.json
└── world/
```

Run directly with ts-node:

```bash
npx ts-node migrate.ts
```

Or compile first:

```bash
npx tsc migrate.ts
node migrate.js
```

> **Warning:** Always create a full backup of your server before running the migration.
