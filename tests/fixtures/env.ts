import 'dotenv/config';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing env var ${name}. Copy .env.example to .env and fill it in.`);
  }
  return value;
}

export const credentials = {
  get standard() {
    return { username: requireEnv('SAUCE_USERNAME'), password: requireEnv('SAUCE_PASSWORD') };
  },
  get lockedOut() {
    return { username: requireEnv('SAUCE_LOCKED_USERNAME'), password: requireEnv('SAUCE_PASSWORD') };
  },
};
