/**
 * Multi-Tenant Database Schema
 * Extracted from LoadHog.pro - production-tested with 50,000+ records
 * Demonstrates company-aware data isolation and strategic indexing
 */

import { pgTable, text, serial, integer, timestamp, varchar, jsonb, boolean, index } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

/**
 * Companies table - Root of multi-tenant architecture
 * Each company gets complete data isolation
 */
export const companies = pgTable("companies", {
  id: serial("id").primaryKey(),
  companyCode: text("company_code").notNull().unique(),
  companyName: text("company_name").notNull(),
  companyAddress: text("company_address"),
  companyPhone: text("company_phone"),
  logoUrl: text("logo_url"),
  primaryColor: text("primary_color").default("#ff6b35"), // Construction orange
  
  // Subscription management
  subscriptionPlan: text("subscription_plan").default("starter"),
  monthlyFee: text("monthly_fee").default("149"),
  billingStatus: text("billing_status").default("active"),
  maxUsers: integer("max_users").default(5),
  maxTicketsPerMonth: integer("max_tickets_per_month").default(1000),
  
  // Stripe integration
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  
  // Customizable SMS templates per company
  smsTemplate: text("sms_template").default(`🚛 {{companyName}} LOAD TICKET

Ticket: {{ticketNumber}}
Material: {{materialType}}
Yards: {{yards}}
Delivered to: {{deliveryAddress}}

📸 Upload photo: {{uploadUrl}}`),
  
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

/**
 * Company Users - Multi-tenant user management
 * Each user belongs to exactly one company
 */
export const companyUsers = pgTable("company_users", {
  id: serial("id").primaryKey(),
  companyId: integer("company_id").notNull().references(() => companies.id),
  displayName: text("display_name").notNull(),
  password: text("password").notNull(), // bcrypt hashed
  phone: text("phone"),
  email: text("email"),
  role: text("role").notNull().default("operator"), // super_admin, admin, operator, viewer
  isActive: boolean("is_active").notNull().default(false),
  
  // Email verification system
  emailVerified: boolean("email_verified").notNull().default(false),
  emailVerificationToken: text("email_verification_token"),
  emailVerificationExpires: timestamp("email_verification_expires"),
  
  // Password reset functionality  
  passwordResetToken: text("password_reset_token"),
  passwordResetExpires: timestamp("password_reset_expires"),
  
  lastLoginAt: timestamp("last_login_at"),
  createdAt: timestamp("created_at").defaultNow(),
  createdBy: integer("created_by"), // Audit trail
});

/**
 * Customers table - Company-scoped customer management
 * Strategic indexing for fast queries across large datasets
 */
export const customers = pgTable("customers", {
  id: serial("id").primaryKey(),
  companyId: integer("company_id").notNull().references(() => companies.id),
  customerName: text("customer_name").notNull(),
  phoneNumber: text("phone_number"),
  email: text("email"),
  address: text("address"),
  
  // Business-specific fields
  paymentTerms: text("payment_terms"), // "Net 30", "Due on receipt"
  billingMode: text("billing_mode"), // "Weekly", "Monthly"  
  creditStatus: text("credit_status"), // "Open", "Closed", "Cash"
  
  isActive: boolean("is_active").default(true),
  archivedBy: integer("archived_by"),
  archivedAt: timestamp("archived_at"),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  // Strategic indexes for multi-tenant queries
  companyIdIdx: index("customers_company_id_idx").on(table.companyId),
  companyNameIdx: index("customers_company_name_idx").on(table.companyId, table.customerName),
}));

/**
 * Load Tickets - Core business entity with comprehensive indexing
 * Handles both cubic yards and tonnage measurements
 */
export const loadTickets = pgTable("load_tickets", {
  id: serial("id").primaryKey(),
  companyId: integer("company_id").notNull().references(() => companies.id),
  ticketNumber: text("ticket_number").notNull(),
  orderId: integer("order_id"),
  truckNumber: text("truck_number").notNull(),
  phoneNumber: text("phone_number").default(""),
  customerId: integer("customer_id").notNull(),
  haulerName: text("hauler_name").notNull(),
  pitNumber: text("pit_number").notNull(),
  materialType: text("material_type").notNull(),
  
  // Dual measurement system
  measurementType: text("measurement_type").notNull().default("cubic_yards"),
  cubicYards: integer("cubic_yards"), // Null if tonnage used
  tonnage: text("tonnage"), // Decimal as text, null if cubic yards used
  
  // Image storage (base64 or URLs)
  screenCapture: text("screen_capture"),
  deliveredPhoto: text("delivered_photo"),
  
  // Audit and lifecycle management
  createdBy: integer("created_by").notNull(),
  callNotes: text("call_notes"),
  isVoided: boolean("is_voided").default(false),
  voidReason: text("void_reason"),
  voidedBy: integer("voided_by"),
  voidedAt: timestamp("voided_at"),
  
  // Transfer tracking between orders
  originalOrderId: integer("original_order_id"),
  transferredAt: timestamp("transferred_at"),
  transferredBy: integer("transferred_by"),
  transferReason: text("transfer_reason"),
  
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  // Performance-critical indexes for analytics and reporting
  companyIdIdx: index("load_tickets_company_id_idx").on(table.companyId),
  createdAtIdx: index("load_tickets_created_at_idx").on(table.createdAt),
  orderIdIdx: index("load_tickets_order_id_idx").on(table.orderId),
  customerIdIdx: index("load_tickets_customer_id_idx").on(table.customerId),
  
  // Composite indexes for complex queries
  companyCreatedAtIdx: index("load_tickets_company_created_at_idx")
    .on(table.companyId, table.createdAt),
  companyCustomerIdx: index("load_tickets_company_customer_idx")
    .on(table.companyId, table.customerId),
}));

/**
 * Validation Schemas with Business Logic
 * Type-safe form validation with complex business rules
 */

// Customer validation with required fields
export const insertCustomerSchema = createInsertSchema(customers).omit({
  id: true,
  companyId: true, // Injected by middleware
  createdBy: true,
  createdAt: true,
}).extend({
  customerName: z.string().min(1, "Customer name is required"),
  phoneNumber: z.string().optional(),
});

// Load ticket validation with measurement business rules
export const insertLoadTicketSchema = createInsertSchema(loadTickets).omit({
  id: true,
  companyId: true,
  ticketNumber: true, // Auto-generated
  createdBy: true,
  createdAt: true,
}).extend({
  measurementType: z.enum(["cubic_yards", "tonnage"]),
  cubicYards: z.number().positive().optional().nullable(),
  tonnage: z.string().optional().nullable(),
}).refine((data) => {
  // Business rule: Exactly one measurement type must have a value
  if (data.measurementType === "cubic_yards") {
    const isValid = data.cubicYards && data.cubicYards > 0;
    const tonnageEmpty = !data.tonnage || data.tonnage.trim() === '';
    return isValid && tonnageEmpty;
  } else if (data.measurementType === "tonnage") {
    const tonnageValue = data.tonnage ? parseFloat(data.tonnage.trim()) : 0;
    const isValid = tonnageValue > 0;
    const cubicYardsEmpty = !data.cubicYards || data.cubicYards <= 0;
    return isValid && cubicYardsEmpty;
  }
  return false;
}, {
  message: "Each ticket must have exactly one measurement type with a positive value",
  path: ["measurementType"]
});

/**
 * Database Relations for Join Queries
 */
export const customersRelations = relations(customers, ({ many }) => ({
  loadTickets: many(loadTickets),
}));

export const loadTicketsRelations = relations(loadTickets, ({ one }) => ({
  customer: one(customers, {
    fields: [loadTickets.customerId],
    references: [customers.id],
  }),
}));

/**
 * TypeScript Types for End-to-End Type Safety
 */
export type Company = typeof companies.$inferSelect;
export type CompanyUser = typeof companyUsers.$inferSelect;
export type Customer = typeof customers.$inferSelect;
export type LoadTicket = typeof loadTickets.$inferSelect;

export type InsertCustomer = z.infer<typeof insertCustomerSchema>;
export type InsertLoadTicket = z.infer<typeof insertLoadTicketSchema>;

/**
 * Query Examples for Common Patterns
 */
export const queryExamples = {
  // Get all tickets for a company (auto-scoped)
  getCompanyTickets: `
    SELECT * FROM load_tickets 
    WHERE company_id = $1 
    ORDER BY created_at DESC 
    LIMIT 50
  `,
  
  // Analytics query with aggregation
  getDailyAnalytics: `
    SELECT 
      DATE(created_at) as date,
      COUNT(*) as total_tickets,
      SUM(CASE WHEN cubic_yards IS NOT NULL THEN cubic_yards ELSE 0 END) as total_cubic_yards,
      COUNT(DISTINCT truck_number) as active_trucks
    FROM load_tickets 
    WHERE company_id = $1 AND created_at >= $2
    GROUP BY DATE(created_at)
    ORDER BY date DESC
  `,
  
  // Customer summary with ticket count
  getCustomerSummary: `
    SELECT 
      c.*,
      COUNT(lt.id) as total_tickets,
      MAX(lt.created_at) as last_ticket_date
    FROM customers c
    LEFT JOIN load_tickets lt ON c.id = lt.customer_id
    WHERE c.company_id = $1 AND c.is_active = true
    GROUP BY c.id
    ORDER BY c.customer_name
  `
};

/**
 * Migration Pattern for Schema Changes
 * Safe migrations without data loss
 */
export const migrationExample = {
  // Step 1: Add new column as nullable
  addColumn: `ALTER TABLE load_tickets ADD COLUMN new_field text;`,
  
  // Step 2: Populate with default values
  populateDefaults: `UPDATE load_tickets SET new_field = 'default_value' WHERE new_field IS NULL;`,
  
  // Step 3: Make column required if needed
  makeRequired: `ALTER TABLE load_tickets ALTER COLUMN new_field SET NOT NULL;`,
  
  // Note: Use Drizzle's `npm run db:push` for automatic schema syncing
};