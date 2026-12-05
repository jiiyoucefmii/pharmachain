import { readContract, getBatchTxHash } from "./chain.js";
import { fetchProof } from "./api.js";
import { verifyCarton } from "./verify.js";

export const runVerify = (cartonCode, serial) =>
  verifyCarton({ contract: readContract, fetchProof, getTxHash: getBatchTxHash }, cartonCode, serial);
