export type PropertyType = 'apartment' | 'house' | 'villa' | 'chalet' | 'studio' | 'loft';
export type PropertyStatus = 'active' | 'setup' | 'inactive';
export type BookingStatus = 'confirmed' | 'pending' | 'checked_in' | 'checked_out' | 'cancelled';
export type BookingSource = 'direct' | 'airbnb' | 'booking_com' | 'vrbo' | 'other';
export type CleaningType = 'turnover' | 'deep_clean' | 'mid_stay' | 'inspection';
export type CleaningStatus = 'todo' | 'in_progress' | 'blocked' | 'done';
export type MaintenanceCategory = 'plumbing' | 'electrical' | 'hvac' | 'appliance' | 'structural' | 'other';
export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export type MaintenanceStatus = 'open' | 'scheduled' | 'in_progress' | 'resolved';
export type InventoryCategory = 'linens' | 'toiletries' | 'kitchen' | 'cleaning' | 'safety' | 'electronics' | 'other';

export interface User {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface Property {
  id: string;
  name: string;
  code: string;
  type: PropertyType;
  status: PropertyStatus;
  address: string;
  city: string;
  country: string;
  bedrooms: number;
  bathrooms: number;
  maxGuests: number;
  nightlyRate: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
  stats?: { upcomingStays: number; openTasks: number };
}

export interface Booking {
  id: string;
  propertyId: string;
  propertyName: string;
  guestName: string;
  guestEmail: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  source: BookingSource;
  status: BookingStatus;
  totalAmount: number;
  notes: string;
  createdAt: string;
}

export interface CleaningTask {
  id: string;
  propertyId: string;
  propertyName: string;
  bookingId: string | null;
  type: CleaningType;
  scheduledFor: string;
  assignee: string;
  status: CleaningStatus;
  notes: string;
  createdAt: string;
}

export interface MaintenanceTicket {
  id: string;
  propertyId: string;
  propertyName: string;
  title: string;
  category: MaintenanceCategory;
  priority: Priority;
  status: MaintenanceStatus;
  assignee: string;
  estimatedCost: number;
  reportedAt: string;
  notes: string;
  createdAt: string;
}

export interface InventoryItem {
  id: string;
  propertyId: string | null;
  propertyName: string | null;
  name: string;
  category: InventoryCategory;
  quantity: number;
  unit: string;
  parLevel: number;
  unitCost: number;
  supplier: string;
  updatedAt: string;
}

export interface ActivityEntry {
  id: string;
  type: string;
  message: string;
  at: string;
  actor: string;
}

export interface DashboardData {
  stats: {
    properties: number;
    activeProperties: number;
    setupProperties: number;
    upcomingCheckIns: number;
    upcomingCheckOuts: number;
    openCleaning: number;
    overdueCleaning: number;
    openMaintenance: number;
    urgentMaintenance: number;
    revenueThisMonth: number;
    bookingsThisMonth: number;
  };
  checkIns: Booking[];
  checkOuts: Booking[];
  cleaningTasks: CleaningTask[];
  maintenanceAlerts: MaintenanceTicket[];
  activity: ActivityEntry[];
  generatedAt: string;
}

export interface Settings {
  orgName: string;
  contactEmail: string;
  timezone: string;
  currency: string;
  notifications: {
    bookingEmails: boolean;
    cleaningReminders: boolean;
    maintenanceAlerts: boolean;
    weeklyDigest: boolean;
  };
  operations: {
    defaultTurnoverHours: number;
    autoAssignCleaners: boolean;
    autoAssignMaintenance: boolean;
    requireInspection: boolean;
  };
}

export interface StaffMember {
  id: string;
  name: string;
  role: string;
}

export interface ListResponse<T> {
  items: T[];
}
