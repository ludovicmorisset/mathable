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

export function createPostgresRateLimitStore(pool,{windowMs=15*60*1000,namespace='http'}={}){
  if(!Number.isSafeInteger(windowMs)||windowMs<=0)throw new RangeError('windowMs doit être un entier positif');
  return {
    windowMs,
    init(){},
    async increment(identifier){
      const key=digest(`${namespace}:${identifier}`);
      const result=await pool.query(`INSERT INTO ip_rate_limits(rate_key,hits,reset_at)
        VALUES($1,1,now()+($2*interval '1 millisecond'))
        ON CONFLICT(rate_key) DO UPDATE SET
          hits=CASE WHEN ip_rate_limits.reset_at<=now() THEN 1 ELSE ip_rate_limits.hits+1 END,
          reset_at=CASE WHEN ip_rate_limits.reset_at<=now() THEN now()+($2*interval '1 millisecond') ELSE ip_rate_limits.reset_at END
        RETURNING hits,reset_at`,[key,windowMs]);
      return {totalHits:result.rows[0].hits,resetTime:new Date(result.rows[0].reset_at)};
    },
    async decrement(identifier){
      const key=digest(`${namespace}:${identifier}`);
      await pool.query('UPDATE ip_rate_limits SET hits=GREATEST(0,hits-1) WHERE rate_key=$1',[key]);
    },
    async resetKey(identifier){
      const key=digest(`${namespace}:${identifier}`);
      await pool.query('DELETE FROM ip_rate_limits WHERE rate_key=$1',[key]);
    }
  };
}
