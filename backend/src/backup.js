import { backupStore, db } from './store.js'
import { existsSync } from 'node:fs'
const destination = process.argv[2]
if (!destination || existsSync(destination)) throw new Error('Provide a new backup destination: npm run backup -- path/to/backup.sqlite')
await backupStore(destination)
db.close()
console.log('Database backup complete.')
