import { signingKey } from "../../session";
import jwt from "@elysiajs/jwt";
import Elysia from "elysia";
import { PaymentsModel } from "./models";
import { PaymentsService } from "./service";

export const app = new Elysia({ prefix: "payments" })
    .use(
        jwt({
            name: 'jwt',
            secret: signingKey
        })
    )
    .resolve(async ({ cookie: { auth }, status, jwt }) => {
        if (!auth?.value) {
            return status(401)
        }

        const decoded = await jwt.verify(auth.value as string);

        if (!decoded || !decoded.userId || typeof decoded.exp !== "number" || decoded.exp <= Date.now() / 1000) {
            return status(401)
        }

        return {
            userId: decoded.userId as string
        }
    })
    .post("/onramp", async ({ userId, status }) => {
        try {
            if (process.env.NODE_ENV === "production" || process.env.ALLOW_DEMO_CREDITS !== "true") {
                return status(403, {message: "Demo top-ups are disabled"});
            }
            const walletBalance = await PaymentsService.onramp(Number(userId));
            return {
                message: "Onramp successful" as const,
                walletBalance
            }
        } catch (e) {
            return status(411, {
                message: "Onramp failed" as const
            })
        }
    }, {
        response: {
            200: PaymentsModel.onrampResponseSchema,
            411: PaymentsModel.onrampFailedResponseSchema
        }
    })
