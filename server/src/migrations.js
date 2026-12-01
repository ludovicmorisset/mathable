import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const migrationsDirectory=fileURLToPath(new URL('../migrations/',import.meta.url));

export async function runMigrations(pool){
  const client=await pool.connect();
  try{
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations(
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    const files=(await fs.readdir(migrationsDirectory)).filter(file=>/^\d+_[a-z0-9_-]+\.sql$/.test(file)).sort();
    await client.query('SELECT pg_advisory_lock($1)',[71403261]);
    try{
      for(const file of files){
        await client.query('BEGIN');
        try{
          const exists=await client.query('SELECT 1 FROM schema_migrations WHERE version=$1',[file]);
          if(!exists.rowCount){
            await client.query(await fs.readFile(path.join(migrationsDirectory,file),'utf8'));
            await client.query('INSERT INTO schema_migrations(version) VALUES($1)',[file]);
          }
          await client.query('COMMIT');
        }catch(error){
          await client.query('ROLLBACK').catch(()=>{});
          throw error;
        }
      }
    }finally{await client.query('SELECT pg_advisory_unlock($1)',[71403261]).catch(()=>{})}
  }finally{client.release()}
}
