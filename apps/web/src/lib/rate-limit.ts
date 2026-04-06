import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { webEnv } from "@/lib/env/web";

// 1. Only initialize Redis if the credentials exist
const hasRedis = webEnv.UPSTASH_REDIS_REST_URL && webEnv.UPSTASH_REDIS_REST_TOKEN;
const redis = hasRedis ? new Redis({
    url: webEnv.UPSTASH_REDIS_REST_URL,
    token: webEnv.UPSTASH_REDIS_REST_TOKEN,
}) : null;

// 2. Only set up the rate limiter if Redis was successfully created
export const baseRateLimit = redis ? new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(100, "1 m"), // 100 requests per minute
    analytics: true,
    prefix: "rate-limit",
}) : null;

export async function checkRateLimit({ request }: { request: Request }) {
    // 3. If the rate limiter is disabled, approve the request immediately
    if (!baseRateLimit) {
        return { success: true, limited: false };
    }

    const ip = request.headers.get("x-forwarded-for") ?? "anonymous";
    const { success } = await baseRateLimit.limit(ip);
    return { success, limited: !success };
}
