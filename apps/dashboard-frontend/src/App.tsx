import type { App } from "app";
import "./index.css";
import { useEffect, useState } from "react";
import { BrowserRouter, Routes, Route, useLocation, Navigate, Outlet } from "react-router";
import { motion, AnimatePresence } from "framer-motion";
import { Signin } from "./pages/Signin";
import { Signup } from "./pages/Signup";
import { Dashboard } from "./pages/Dashboard";
import { Credits } from "./pages/Credits";
import { ApiKeys } from "./pages/ApiKeys";
import { Landing } from "./pages/Landing";
import { Metrics } from "./pages/Metrics";
import { ProviderHealth } from "./pages/ProviderHealth";
import { Chat } from "./pages/Chat";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ElysiaClientContextProvider } from "./providers/Eden";
import { treaty } from "@elysiajs/eden";
import { PRIMARY_API_URL } from "./lib/env";



const host = PRIMARY_API_URL.replace(/^https?:\/\//, '');
const client = treaty<App>(host, {
  fetch: {
    credentials: 'include'
  }
});


const queryClient = new QueryClient()

function Account() {
  const [state, setState] = useState("checking");
  useEffect(() => {
    const controller = new AbortController();
    fetch(PRIMARY_API_URL + "/auth/profile", {
      credentials: "include", cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(35000)]),
    }).then(async r => {
      if (r.status === 401 || r.status === 403) return setState("guest");
      if (!r.ok || typeof (await r.json()).walletBalance !== "number") throw Error();
      setState("active");
    }).catch(() => { if (!controller.signal.aborted) setState("offline"); });
    const restored = (e: PageTransitionEvent) => { if (e.persisted) window.location.reload(); };
    window.addEventListener("pageshow", restored);
    return () => { controller.abort(); window.removeEventListener("pageshow", restored); };
  }, []);
  if (state === "guest") return <Navigate replace to="/signin" />;
  if (state === "active") return <Outlet />;
  return <main className="grid min-h-screen place-content-center bg-[#09090b] text-center text-white">
    {state === "checking" ? <p role="status">Checking your Warp session…</p> :
      <div role="alert">Warp could not verify your session.<button className="ml-3 underline" onClick={() => location.reload()}>Retry</button></div>}
    <a className="mt-4 underline" href="/signin">Sign in</a><a className="mt-2 underline" href="/signup">Sign up</a>
  </main>;
}

function AnimatedRoutes() {
  const location = useLocation();

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={location.pathname}
        initial={{ opacity: 0, y: 12, filter: "blur(10px)" }}
        animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
        exit={{ opacity: 0, y: -12, filter: "blur(10px)" }}
        transition={{ duration: 0.45, ease: [0.19, 1, 0.22, 1] }}
        className="min-h-screen"
      >
        <Routes location={location} key={location.pathname}>
          <Route path={"/"} element={<Landing />} />
          <Route path={"/signup"} element={<Signup />} />
          <Route path={"/signin"} element={<Signin />} />
          <Route element={<Account />}>
          <Route path={"/dashboard"} element={<Dashboard />} />
          <Route path={"/wallet"} element={<Credits />} />
          <Route path={"/api-keys"} element={<ApiKeys />} />
          <Route path={"/metrics"} element={<Metrics />} />
          <Route path={"/dashboard/provider-health"} element={<ProviderHealth />} />
          <Route path={"/chat"} element={<Chat />} />
          </Route>
        </Routes>
      </motion.div>
    </AnimatePresence>
  );
}

export function App() {

  return (
    <QueryClientProvider client={queryClient}>
      <ElysiaClientContextProvider value={client}>
        <BrowserRouter>
          <AnimatedRoutes />
        </BrowserRouter>
      </ElysiaClientContextProvider>
    </QueryClientProvider>
  );
}

export default App;