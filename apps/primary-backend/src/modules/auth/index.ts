import { signingKey } from "../../session";
import { Elysia } from "elysia";
import { AuthModel } from "./models";
import { AuthService } from "./service";
import jwt from "@elysiajs/jwt";

export const app = new Elysia({ prefix: "/auth" })
  .use(
    jwt({
      name: 'jwt',
      secret: signingKey,
    })
  )
  .post("/sign-up", async ({ body, status }) => {
    try {
      const userId = await AuthService.signup(body.email, body.password);
      return { id: userId };
    } catch (error) {
      return status(400, {
        message: "Error while signing up"
      })
    }
  }, {
    body: AuthModel.signupSchema,
    response: {
      200: AuthModel.signupResponseSchema,
      400: AuthModel.signupFailedResponseSchema,
    }
  })
  .post("/sign-in", async ({ jwt, body, status, cookie: { auth } }) => {

    const { correctCredentials, userId } = await AuthService.signin(body.email, body.password);
    if (correctCredentials && userId) {
      const token = await jwt.sign({ userId, exp: Math.floor(Date.now() / 1000) + 86400 })

      auth.set({
        value: token,
        httpOnly: true,
        path: "/",
        secure: process.env.NODE_ENV === "production" || process.env.FRONTEND_ORIGIN?.startsWith("https:") === true,
        sameSite: "lax",
        maxAge: 86400,
      })
      return {
        message: "Signed in successfully"
      }
    } else {
      return status(403, {
        message: "Incorrect credentials"
      })
    }
  }, {
    body: AuthModel.signinSchema,
    response: {
      200: AuthModel.signinResponseSchema,
      403: AuthModel.signinFailureResponseSchema,
    }
  })
  .post("/sign-out", ({ cookie: { auth } }) => {
    auth.set({ value: "", path: "/", httpOnly: true, sameSite: "lax",
      secure: process.env.NODE_ENV === "production", maxAge: 0, expires: new Date(0) });
    return { signedOut: true };
  })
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
  .get("/profile", async ({ userId, status }) => {
    const userData = await AuthService.getUserDetails(Number(userId));
    if (!userData) {
      return status(400, {
        message: "Error while fetching user details"
      })
    }
    return userData
  }, {
    response: {
      200: AuthModel.profileResponseSchema,
      400: AuthModel.profileResponseErrorSchema
    }
  })
