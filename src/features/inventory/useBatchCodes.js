/*
 * D-096: batch codes already in use, loaded once each time a dialog that types a batch code opens, so the field can
 * say "already used" as you type. The services check again on save.
 */
import { batchCodesInUse } from '../../data/inventoryService.js';
import { batchCodeError } from '../../domain/batches.js';

export function useBatchCodes(adapter, open) {
  const [used, setUsed] = React.useState(null);
  React.useEffect(() => {
    if (!open) return undefined;
    let live = true;
    setUsed(null);
    batchCodesInUse(adapter).then((s) => { if (live) setUsed(s); }).catch(() => { if (live) setUsed(null); });
    return () => { live = false; };
  }, [open, adapter]);
  return used;
}

/** Error to show under a batch code field while typing (only once something is typed; required is checked on save). */
export const liveBatchCodeError = (code, used, self = null) => (String(code || '').trim() ? batchCodeError(code, { used, self }) : null);
