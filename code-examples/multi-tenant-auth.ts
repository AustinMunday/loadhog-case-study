/**
 * Multi-Tenant Authentication System
 * Extracted from LoadHog.pro - session-based auth with company isolation
 */

import express from "express";
import session from "express-session";

// Session data interface for multi-tenant system
declare module "express-session" {
  interface SessionData {
    user?: {
      id: number;
      companyId: number;
      companyCode: string;
      displayName: string;
      role: 'super_admin' | 'admin' | 'operator' | 'viewer';
      isActive: boolean;
      isSuperAdmin?: boolean;
    };
  }
}

// User cache to avoid repeated database calls
const userCache = new Map<string, { user: any; timestamp: number }>();
const USER_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

/**
 * Core authentication middleware with company isolation
 * Validates session and ensures user belongs to their company's data
 */
export const requireAuth = async (
  req: express.Request, 
  res: express.Response, 
  next: express.NextFunction
) => {
  if (!req.session.user) {
    return res.status(401).json({ message: "Authentication required" });
  }
  
  // Check cache first for performance
  const cacheKey = `${req.session.user.companyId}:${req.session.user.id}`;
  const cached = userCache.get(cacheKey);
  
  if (cached && (Date.now() - cached.timestamp) < USER_CACHE_TTL) {
    if (!cached.user || !cached.user.isActive) {
      req.session.destroy(() => {});
      return res.status(401).json({ message: "User account is inactive" });
    }
    return next();
  }
  
  // Validate against database if not cached
  const user = await storage.getCompanyUser(req.session.user.id);
  userCache.set(cacheKey, { user, timestamp: Date.now() });
  
  if (!user || !user.isActive) {
    req.session.destroy(() => {});
    return res.status(401).json({ message: "User account is inactive" });
  }
  
  next();
};

/**
 * Role-based authorization middleware
 * Ensures user has required role within their company
 */
export const requireRole = (requiredRole: string) => {
  return async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!req.session.user) {
      return res.status(401).json({ message: "Authentication required" });
    }
    
    const user = await storage.getCompanyUser(req.session.user.id);
    
    if (!user || user.role !== requiredRole) {
      return res.status(403).json({ 
        message: `${requiredRole} access required` 
      });
    }
    
    next();
  };
};

/**
 * Get current user's company context
 * Critical for multi-tenant data isolation
 */
export const getCurrentCompanyId = (req: express.Request): number | null => {
  return req.session.user?.companyId || null;
};

/**
 * Middleware to automatically inject companyId into database queries
 * Ensures complete data isolation between tenants
 */
export const injectCompanyContext = (
  req: express.Request, 
  res: express.Response, 
  next: express.NextFunction
) => {
  const companyId = getCurrentCompanyId(req);
  
  if (!companyId) {
    return res.status(401).json({ message: "Company context required" });
  }
  
  // Attach to request for use in controllers
  (req as any).companyId = companyId;
  next();
};

/**
 * Session configuration optimized for production
 */
export function getSession() {
  const isProduction = process.env.NODE_ENV === 'production';
  
  return session({
    secret: process.env.SESSION_SECRET || "your-secret-key",
    resave: false,
    saveUninitialized: false,
    name: 'app_session',
    cookie: {
      secure: isProduction, // HTTPS in production
      httpOnly: true,
      maxAge: 8 * 60 * 60 * 1000, // 8 hours
      sameSite: 'lax',
    },
  });
}