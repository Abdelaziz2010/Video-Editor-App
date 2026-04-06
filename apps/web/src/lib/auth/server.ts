import { betterAuth, type RateLimit } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { Redis } from "@upstash/redis";
import { db } from "@/lib/db";
import { webEnv } from "@/lib/env/web";

// 1. Only initialize Redis if the credentials exist
const hasRedis = webEnv.UPSTASH_REDIS_REST_URL && webEnv.UPSTASH_REDIS_REST_TOKEN;
const redis = hasRedis ? new Redis({
    url: webEnv.UPSTASH_REDIS_REST_URL,
    token: webEnv.UPSTASH_REDIS_REST_TOKEN,
}) : null;

// 2. Only initialize BetterAuth if the secret exists
// We cast it as 'any' so TypeScript doesn't throw errors in other files that import it
export const auth = webEnv.BETTER_AUTH_SECRET ? betterAuth({
    database: drizzleAdapter(db, {
        provider: "pg",
        usePlural: true,
    }),
    secret: webEnv.BETTER_AUTH_SECRET,
    user: {
        deleteUser: {
            enabled: true,
        },
    },
    emailAndPassword: {
        enabled: true,
    },
    // 3. Only attach the rate limit storage if Redis is active
    ...(redis && {
        rateLimit: {
            storage: "secondary-storage",
            customStorage: {
                get: async (key) => {
                    const value = await redis.get(key);
                    return value as RateLimit | undefined;
                },
                set: async (key, value) => {
                    await redis.set(key, value);
                },
            },
        },
    }),
    baseURL: webEnv.NEXT_PUBLIC_SITE_URL,
    appName: "OpenCut",
    trustedOrigins: [webEnv.NEXT_PUBLIC_SITE_URL],
}) : null as any; 

export type Auth = typeof auth;
