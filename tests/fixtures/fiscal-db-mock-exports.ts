// A Bun module mock can be the first import of @/lib/db in the process. Make
// the fiscal exports available to ESM without treating a fake as a scoped client.
// Tests that exercise the calendar must supply their own tenant-aware override.
export const fiscalDbMockExports = {
  scopedCompanyId: async (): Promise<number> => {
    throw new Error("This test did not provide a scoped fiscal company fixture.");
  },
  markFiscalCalendarUsed: async (): Promise<void> => {
    throw new Error("This test did not provide a fiscal first-use write fixture.");
  },
};
