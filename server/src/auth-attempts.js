import {digest} from './auth.js';

export function createAuthAttemptStore(pool,{windowMs=15*60*1000}={}){
  if(!Number.isSafeInteger(windowMs)||windowMs<=0)throw new RangeError('windowMs doit être un entier positif');
  return {
    async increment(namespace,identifier){
      const key=digest(`${namespace}:${String(identifier).trim().toLowerCase()}`);
      const result=await pool.query(`INSERT INTO auth_attempts(attempt_key,attempts,expires_at)
        VALUES($1,1,now()+($2*interval '1 millisecond'))
        ON CONFLICT(attempt_key) DO UPDATE SET
          attempts=CASE WHEN auth_attempts.expires_at<=now() THEN 1 ELSE auth_attempts.attempts+1 END,
          expires_at=CASE WHEN auth_attempts.expires_at<=now() THEN now()+($2*interval '1 millisecond') ELSE auth_attempts.expires_at END
        RETURNING attempts`,[key,windowMs]);
      return result.rows[0].attempts;
    },
    async reset(namespace,identifier){
      const key=digest(`${namespace}:${String(identifier).trim().toLowerCase()}`);
      await pool.query('DELETE FROM auth_attempts WHERE attempt_key=$1',[key]);
    },
    async cleanup(){
      await pool.query('DELETE FROM auth_attempts WHERE expires_at<=now()');
    }
  };
}
