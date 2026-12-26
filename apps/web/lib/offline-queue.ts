// Offline Queue for Kissa
// Stores pending operations when offline and syncs when back online

const QUEUE_KEY = 'kissa_offline_queue';

export interface QueuedOperation {
  id: string;
  type: 'CREATE_BREW' | 'UPDATE_BREW' | 'RATING' | 'GRINDER_APPLY';
  data: Record<string, unknown>;
  timestamp: number;
  retries: number;
}

// Get queued operations from localStorage
export function getQueue(): QueuedOperation[] {
  if (typeof window === 'undefined') return [];
  try {
    const stored = localStorage.getItem(QUEUE_KEY);
    return stored ? JSON.parse(stored) : [];
  } catch {
    return [];
  }
}

// Save queue to localStorage
function saveQueue(queue: QueuedOperation[]) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

// Add operation to queue
export function addToQueue(operation: Omit<QueuedOperation, 'id' | 'timestamp' | 'retries'>) {
  const queue = getQueue();
  const newOp: QueuedOperation = {
    ...operation,
    id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    timestamp: Date.now(),
    retries: 0,
  };
  queue.push(newOp);
  saveQueue(queue);
  return newOp;
}

// Remove operation from queue
export function removeFromQueue(id: string) {
  const queue = getQueue();
  const newQueue = queue.filter((op) => op.id !== id);
  saveQueue(newQueue);
}

// Process a single operation
async function processOperation(
  op: QueuedOperation,
  apiUrl: string
): Promise<'synced' | 'retry' | 'rejected'> {
  try {
    let endpoint = '';
    let method = 'POST';
    let body = op.data;

    switch (op.type) {
      case 'CREATE_BREW':
        endpoint = '/api/brews';
        break;
      case 'UPDATE_BREW':
        endpoint = `/api/brews/${op.data.id}`;
        method = 'PATCH';
        break;
      case 'RATING':
        endpoint = `/api/brews/${op.data.brewId}/rating`;
        method = 'PATCH';
        body = op.data.rating as Record<string, unknown>;
        break;
      case 'GRINDER_APPLY':
        endpoint = '/api/grinder/apply';
        break;
      default:
        return 'rejected';
    }

    const res = await fetch(`${apiUrl}${endpoint}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (res.ok) return 'synced';
    return res.status >= 400 && res.status < 500 && res.status !== 429 ? 'rejected' : 'retry';
  } catch {
    return 'retry';
  }
}

let syncing = false;

export async function processQueue(apiUrl: string) {
  if (syncing) return;
  syncing = true;
  try {
    for (const op of getQueue()) {
      if (op.retries < 0) continue;
      const result = await processOperation(op, apiUrl);
      if (result === 'synced') removeFromQueue(op.id);
      if (result === 'retry') return;
      if (result === 'rejected') {
        saveQueue(getQueue().map((item) => item.id === op.id ? { ...item, retries: -1 } : item));
      }
    }
  } finally {
    syncing = false;
  }
}

export function hasPendingOperations(): boolean {
  return getQueue().some((op) => op.retries >= 0);
}
