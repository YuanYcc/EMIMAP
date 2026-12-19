// Shared by browser scenarios and the compiled Java and C# contract check.
export const android = {
  format: "emimap.native-bench",
  version: 1,
  suite: "Android-1",
  at: 1782921600000,
  workers: 4,
  compatibility: null,
  rates: {
    cpu: 120.25,
    parallel: 320.5,
    memory: 2200,
    graphics: 13.5,
    write: null,
    read: null,
  },
} as const;
export const windows = {
  ...android,
  suite: "Jimi-1",
  workers: 8,
  compatibility: false,
  rates: { ...android.rates, graphics: null, write: 498.75, read: 2010 },
} as const;
