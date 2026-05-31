import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

/**
 * ==========================================
 * CONFIGURATION & CONSTANTS
 * ==========================================
 */
const SERVER_ROOT = __dirname;
const WORLD_DIR = path.join(SERVER_ROOT, 'world');

// Extensions treated as text for internal content replacement
const TEXT_EXTENSIONS = ['.json', '.toml', '.snbt', '.txt', '.conf', '.properties'];

interface UserCacheEntry {
    name: string;
    uuid: string;
    expiresOn?: string;
}

interface FileSystemStructure {
    files: string[];
    dirs: string[];
}

/**
 * ==========================================
 * UTILITY FUNCTIONS
 * ==========================================
 */

/**
 * Generates an offline Minecraft UUID based on the player's username.
 * Matches the official MD5 generation logic used by vanilla Minecraft.
 * * @param username The player's exact in-game username.
 * @returns The formatted offline UUID (e.g., xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx).
 */
function generateOfflineUuid(username: string): string {
    const hash = crypto.createHash('md5').update(`OfflinePlayer:${username}`).digest();
    
    // Set version (3) and variant (RFC4122) for the UUID
    hash[6] = (hash[6] & 0x0f) | 0x30; 
    hash[8] = (hash[8] & 0x3f) | 0x80; 
    
    const hex = hash.toString('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Recursively scans a directory and separates paths into files and directories.
 * * @param dirPath The root directory to scan.
 * @param items Accumulator for the recursive structure.
 * @returns An object containing arrays of file paths and directory paths.
 */
function walkDirectory(dirPath: string, items: FileSystemStructure = { files: [], dirs: [] }): FileSystemStructure {
    if (!fs.existsSync(dirPath)) return items;
    
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    
    for (const entry of entries) {
        const fullPath = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
            items.dirs.push(fullPath);
            walkDirectory(fullPath, items);
        } else {
            items.files.push(fullPath);
        }
    }
    
    return items;
}

/**
 * ==========================================
 * CORE MIGRATION LOGIC
 * ==========================================
 */

async function startMigration(): Promise<void> {
    console.log('🚀 Starting local UUID migration process...');

    // ---------------------------------------------------------
    // STEP 1: IDENTITY MAPPING
    // ---------------------------------------------------------
    const usercachePath = path.join(SERVER_ROOT, 'usercache.json');
    if (!fs.existsSync(usercachePath)) {
        console.error('❌ Error: usercache.json not found! It is required to map usernames to UUIDs.');
        process.exit(1);
    }

    const usercache: UserCacheEntry[] = JSON.parse(fs.readFileSync(usercachePath, 'utf8'));
    const uuidMap = new Map<string, string>(); // Maps Online UUID -> Offline UUID

    const playerDataPath = path.join(WORLD_DIR, 'playerdata');
    if (!fs.existsSync(playerDataPath)) {
        console.error(`❌ Error: playerdata folder not found at ${playerDataPath}`);
        process.exit(1);
    }

    const onlineUuids = fs.readdirSync(playerDataPath)
        .filter(file => file.endsWith('.dat'))
        .map(file => file.replace('.dat', ''));

    console.log(`🔍 Found ${onlineUuids.length} unique players in playerdata. Generating offline UUIDs...`);

    for (const onlineUuid of onlineUuids) {
        const cacheEntry = usercache.find(user => user.uuid === onlineUuid);
        if (!cacheEntry) {
            console.warn(`⚠️ Warning: Username not found in usercache for UUID ${onlineUuid}. Skipping...`);
            continue;
        }

        const offlineUuid = generateOfflineUuid(cacheEntry.name);
        uuidMap.set(onlineUuid, offlineUuid);
        console.log(`✅ [${cacheEntry.name}] Mapped: ${onlineUuid} -> ${offlineUuid}`);
    }

    if (uuidMap.size === 0) {
        console.log('ℹ️ No valid UUIDs mapped. Exiting...');
        return;
    }

    // ---------------------------------------------------------
    // STEP 2: INTERNAL CONTENT REPLACEMENT
    // ---------------------------------------------------------
    console.log('\n📝 Step 2: Updating internal content in text files...');
    
    const allStructure = walkDirectory(WORLD_DIR);
    const filesForContentUpdate = [
        ...allStructure.files,
        path.join(SERVER_ROOT, 'usercache.json'),
        path.join(SERVER_ROOT, 'usernamecache.json')
    ].filter(filePath => fs.existsSync(filePath));

    for (const filePath of filesForContentUpdate) {
        const ext = path.extname(filePath).toLowerCase();
        
        if (TEXT_EXTENSIONS.includes(ext)) {
            let content = fs.readFileSync(filePath, 'utf8');
            let hasChanges = false;

            uuidMap.forEach((offlineUuid, onlineUuid) => {
                if (content.includes(onlineUuid)) {
                    content = content.split(onlineUuid).join(offlineUuid);
                    hasChanges = true;
                }
            });

            if (hasChanges) {
                fs.writeFileSync(filePath, content, 'utf8');
                console.log(`   📝 Updated content: ${path.relative(SERVER_ROOT, filePath)}`);
            }
        }
    }

    // ---------------------------------------------------------
    // STEP 3: PHYSICAL FILE AND FOLDER RENAMING (BOTTOM-UP)
    // ---------------------------------------------------------
    console.log('\n🗂️ Step 3: Renaming physical files and directories...');

    // Combine files and directories, then sort by length descending (bottom-up approach)
    // This ensures child files are renamed before their parent directories
    const allPaths = [...allStructure.files, ...allStructure.dirs]
        .sort((a, b) => b.length - a.length);

    let renameCount = 0;

    for (const itemPath of allPaths) {
        if (!fs.existsSync(itemPath)) continue;

        const itemName = path.basename(itemPath);
        let newItemName = itemName;
        let requiresRename = false;

        uuidMap.forEach((offlineUuid, onlineUuid) => {
            if (newItemName.includes(onlineUuid)) {
                newItemName = newItemName.split(onlineUuid).join(offlineUuid);
                requiresRename = true;
            }
        });

        if (requiresRename) {
            const newPath = path.join(path.dirname(itemPath), newItemName);
            try {
                fs.renameSync(itemPath, newPath);
                renameCount++;
                console.log(`   🔄 Renamed: ${itemName} -> ${newItemName}`);
            } catch (err) {
                console.error(`   ❌ Failed to rename ${itemName}:`, err);
            }
        }
    }

    console.log(`\n🎉 Migration completed successfully! ${renameCount} files/directories were renamed.`);
    console.log('⚠️ Reminder: Ensure "online-mode=false" is set in your server.properties before starting the server.');
}

// Execute the main process
startMigration().catch(err => {
    console.error('❌ An unexpected error occurred during migration:', err);
    process.exit(1);
});
