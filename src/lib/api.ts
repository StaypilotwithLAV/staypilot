import type {
  Booking, CleaningTask, DashboardData, InventoryItem, ListResponse, MaintenanceTicket,
  Property, Settings, StaffMember, User,
} from './types';

export class ApiError extends Error {
  status: number;
  fields?: Record<string, string>;

  constructor(status: number, message: string, fields?: Record<string, string>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.fields = fields;
  }
}

type Body = Record<string, unknown>;

async function request<T>(path: string, options: { method?: string; body?: Body } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: options.method || 'GET',
      credentials: 'same-origin',
      headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Unable to reach the StayPilot server. Check your connection and try again.');
  }

  let payload: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!res.ok) {
    const data = (payload || {}) as { error?: string; fields?: Record<string, string> };
    throw new ApiError(res.status, data.error || `Request failed (${res.status})`, data.fields);
  }

  return payload as T;
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong. Please try again.';
}

export const api = {
  auth: {
    me: () => request<{ user: User | null }>('/auth/me').then((r) => r.user),
    login: (email: string, password: string) =>
      request<{ user: User }>('/auth/login', { method: 'POST', body: { email, password } }).then((r) => r.user),
    logout: () => request<{ ok: true }>('/auth/logout', { method: 'POST' }),
    updateProfile: (body: Body) => request<{ user: User }>('/auth/profile', { method: 'PATCH', body }).then((r) => r.user),
    changePassword: (body: Body) => request<{ ok: true }>('/auth/password', { method: 'POST', body }),
  },
  dashboard: () => request<DashboardData>('/dashboard'),
  properties: {
    list: () => request<ListResponse<Property>>('/properties').then((r) => r.items),
    create: (body: Body) => request<{ item: Property }>('/properties', { method: 'POST', body }).then((r) => r.item),
    update: (id: string, body: Body) => request<{ item: Property }>(`/properties/${id}`, { method: 'PATCH', body }).then((r) => r.item),
    remove: (id: string) => request<{ ok: true }>(`/properties/${id}`, { method: 'DELETE' }),
  },
  bookings: {
    list: () => request<ListResponse<Booking>>('/bookings').then((r) => r.items),
    create: (body: Body) => request<{ item: Booking }>('/bookings', { method: 'POST', body }).then((r) => r.item),
    update: (id: string, body: Body) => request<{ item: Booking }>(`/bookings/${id}`, { method: 'PATCH', body }).then((r) => r.item),
    remove: (id: string) => request<{ ok: true }>(`/bookings/${id}`, { method: 'DELETE' }),
  },
  cleaning: {
    list: () => request<ListResponse<CleaningTask>>('/cleaning').then((r) => r.items),
    create: (body: Body) => request<{ item: CleaningTask }>('/cleaning', { method: 'POST', body }).then((r) => r.item),
    update: (id: string, body: Body) => request<{ item: CleaningTask }>(`/cleaning/${id}`, { method: 'PATCH', body }).then((r) => r.item),
    remove: (id: string) => request<{ ok: true }>(`/cleaning/${id}`, { method: 'DELETE' }),
  },
  maintenance: {
    list: () => request<ListResponse<MaintenanceTicket>>('/maintenance').then((r) => r.items),
    create: (body: Body) => request<{ item: MaintenanceTicket }>('/maintenance', { method: 'POST', body }).then((r) => r.item),
    update: (id: string, body: Body) => request<{ item: MaintenanceTicket }>(`/maintenance/${id}`, { method: 'PATCH', body }).then((r) => r.item),
    remove: (id: string) => request<{ ok: true }>(`/maintenance/${id}`, { method: 'DELETE' }),
  },
  inventory: {
    list: () => request<ListResponse<InventoryItem>>('/inventory').then((r) => r.items),
    create: (body: Body) => request<{ item: InventoryItem }>('/inventory', { method: 'POST', body }).then((r) => r.item),
    update: (id: string, body: Body) => request<{ item: InventoryItem }>(`/inventory/${id}`, { method: 'PATCH', body }).then((r) => r.item),
    remove: (id: string) => request<{ ok: true }>(`/inventory/${id}`, { method: 'DELETE' }),
  },
  settings: {
    get: () => request<{ settings: Settings }>('/settings').then((r) => r.settings),
    update: (body: Body) => request<{ settings: Settings }>('/settings', { method: 'PATCH', body }).then((r) => r.settings),
  },
  team: {
    list: () => request<ListResponse<StaffMember>>('/team').then((r) => r.items),
  },
};
