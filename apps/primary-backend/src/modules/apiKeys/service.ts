import { createHash, randomBytes } from "node:crypto";
import { prisma } from "db";

export abstract class ApiKeyService {
    static createRandomApiKey() {
        return "sk-or-v1-" + randomBytes(24).toString("hex");
    }

    static async createApiKey(name: string, userId: number): Promise<{
        id: string,
        apiKey: string
    }> {

        const apiKey = ApiKeyService.createRandomApiKey();
        const apiKeyDb = await prisma.apiKey.create({
            data: {
                name, 
                apiKey: "sha256:" + createHash("sha256").update(apiKey).digest("hex"),
                userId
            }
        })

        return {
            id: apiKeyDb.id.toString(),
            apiKey
        }
    }

    static async getApiKeys(userId: number) {
        const apiKeys = await prisma.apiKey.findMany({
            where: {
                userId: userId,
                deleted: false
            }
        })

        return apiKeys.map(apiKey => ({
            id: apiKey.id.toString(),
            apiKey: "Key #" + apiKey.id,
            name: apiKey.name,
            credisConsumed: apiKey.creditsConsumed,
            lastUsed: apiKey.lastUsed,
            disabled: apiKey.disabled
        }))
    }

    static async updateApiKeyDisabled(apiKeyId: number, userId: number, disabled: boolean) {
        await prisma.apiKey.update({
            where: {
                id: apiKeyId,
                userId
            },
            data: {
                disabled
            }
        })
    }

    static async delete(id: number, userId: number) {
        await prisma.apiKey.update({
            where: {
                id,
                userId
            },
            data: {
                deleted: true
            }
        })
    }
}