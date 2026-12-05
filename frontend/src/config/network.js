const host = window.location.hostname;
export const RPC_URL     = import.meta.env.VITE_RPC_URL     || `http://${host}:8545`;
export const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || `http://${host}:4000`;
export const CHAIN_ID = 31337;
