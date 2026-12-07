/**
 * Browser stub for Node's `fs`, required by @anchor-lang/core's browser build
 * (NodeWallet code path). It is never executed in the browser — if it is,
 * fail loudly rather than silently returning garbage.
 */
module.exports = new Proxy(
  {},
  {
    get() {
      throw new Error("fs is not available in the browser (anchor-core stub)");
    },
  },
);
