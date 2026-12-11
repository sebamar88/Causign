/** Recorded as `metadata["causign.version"]` on plans, traces and results. */
// `as string` keeps the type wide; the lockstep test matches ` = "x.y.z"`.
export const causignVersion = "0.3.0" as string;
/** Where this package's built code is, for the build digest. */
export const protocolModuleUrl: string = import.meta.url;
