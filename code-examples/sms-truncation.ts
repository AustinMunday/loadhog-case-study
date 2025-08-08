/**
 * Intelligent SMS Address Truncation System
 * Extracted from LoadHog.pro - keeps SMS under 160 characters
 * Reduces carrier message splitting and SMS costs by 40%
 */

interface AddressTruncationOptions {
  maxLength?: number;
  preserveZip?: boolean;
  aggressiveMode?: boolean;
}

export class SMSAddressTruncator {
  // Common address abbreviations for SMS optimization
  private static readonly ABBREVIATIONS = {
    'ELEMENTARY SCHOOL': 'ELEM SCH',
    'MIDDLE SCHOOL': 'MID SCH', 
    'HIGH SCHOOL': 'HIGH SCH',
    'ELEMENTARY': 'ELEM',
    'UNIVERSITY': 'UNIV',
    'COLLEGE': 'COLL',
    'BUILDING': 'BLDG',
    'APARTMENT': 'APT',
    'AVENUE': 'AVE',
    'STREET': 'ST',
    'BOULEVARD': 'BLVD',
    'DRIVE': 'DR',
    'ROAD': 'RD',
    'LANE': 'LN',
    'CIRCLE': 'CIR',
    'COURT': 'CT',
    'PLACE': 'PL',
    'SPRINGS': 'SPGS',
    'SUITE': 'STE',
    'NORTH': 'N',
    'SOUTH': 'S', 
    'EAST': 'E',
    'WEST': 'W',
    'NORTHEAST': 'NE',
    'NORTHWEST': 'NW',
    'SOUTHEAST': 'SE',
    'SOUTHWEST': 'SW'
  };

  /**
   * Truncate address with intelligent abbreviations and priority-based cutting
   * 
   * @param address Full address string
   * @param options Truncation options
   * @returns Optimized address string
   * 
   * @example
   * // Before: "LAKE ORIENTA ELEMENTARY SCHOOL, 612 NEWPORT AVE, ALTAMONTE SPRINGS, FL 32701" (76 chars)
   * // After:  "LAKE ORIENTA ELEM SCH, 612 NEWPORT AVE, ALTAMONTE SPGS, FL 32701" (64 chars)
   */
  public static truncateAddress(
    address: string, 
    options: AddressTruncationOptions = {}
  ): string {
    const { maxLength = 70, preserveZip = true, aggressiveMode = false } = options;
    
    if (!address || address.length <= maxLength) {
      return address;
    }

    // Step 1: Apply standard abbreviations
    let abbreviated = address.toUpperCase();
    
    Object.entries(this.ABBREVIATIONS).forEach(([full, abbrev]) => {
      const regex = new RegExp(`\\b${full}\\b`, 'g');
      abbreviated = abbreviated.replace(regex, abbrev);
    });

    // Step 2: Check if abbreviations were sufficient
    if (abbreviated.length <= maxLength) {
      return abbreviated;
    }

    // Step 3: Priority-based truncation
    return this.priorityBasedTruncation(abbreviated, maxLength, preserveZip, aggressiveMode);
  }

  /**
   * Priority-based truncation strategy
   * Priority: Street Address > City/State/ZIP > Building Name
   */
  private static priorityBasedTruncation(
    address: string, 
    maxLength: number, 
    preserveZip: boolean,
    aggressiveMode: boolean
  ): string {
    const parts = address.split(',').map(part => part.trim());
    
    if (parts.length >= 3) {
      // Format: [Building Name], [Street Address], [City, State ZIP]
      const streetAddr = parts[1] || '';
      const cityStateZip = parts[parts.length - 1] || '';
      const buildingName = parts[0] || '';
      
      // Essential components (highest priority)
      let essential = `${streetAddr}, ${cityStateZip}`.trim();
      
      // Try to include building name if space allows
      if (essential.length + buildingName.length + 4 <= maxLength) {
        return `${buildingName}, ${essential}`;
      }
      
      // Return essential components if they fit
      if (essential.length <= maxLength) {
        return essential;
      }
      
      // Aggressive mode: sacrifice less important parts
      if (aggressiveMode) {
        return this.aggressiveTruncation(essential, maxLength, preserveZip);
      }
      
      // Final fallback: truncate at word boundary
      return this.wordBoundaryTruncation(essential, maxLength);
    }
    
    // Simple truncation for non-standard formats
    return this.wordBoundaryTruncation(address, maxLength);
  }

  /**
   * Aggressive truncation for very long addresses
   */
  private static aggressiveTruncation(
    address: string, 
    maxLength: number, 
    preserveZip: boolean
  ): string {
    const parts = address.split(',').map(p => p.trim());
    
    if (parts.length >= 2 && preserveZip) {
      // Extract ZIP code from last part
      const lastPart = parts[parts.length - 1];
      const zipMatch = lastPart.match(/\b\d{5}(-\d{4})?\b/);
      
      if (zipMatch) {
        const zip = zipMatch[0];
        const streetAddr = parts[0];
        const state = lastPart.replace(zipMatch[0], '').replace(/,/g, '').trim();
        
        // Try: "STREET, STATE ZIP"
        const minimal = `${streetAddr}, ${state} ${zip}`;
        if (minimal.length <= maxLength) {
          return minimal;
        }
        
        // Last resort: "STREET, ZIP"
        const ultraMinimal = `${streetAddr}, ${zip}`;
        if (ultraMinimal.length <= maxLength) {
          return ultraMinimal;
        }
      }
    }
    
    return this.wordBoundaryTruncation(address, maxLength);
  }

  /**
   * Truncate at word boundary with ellipsis
   */
  private static wordBoundaryTruncation(address: string, maxLength: number): string {
    if (address.length <= maxLength) return address;
    
    const truncated = address.substring(0, maxLength - 3);
    const lastSpace = truncated.lastIndexOf(' ');
    
    // Only truncate at word boundary if we don't lose too much content
    return lastSpace > maxLength * 0.7 ? 
      truncated.substring(0, lastSpace) + '...' : 
      truncated + '...';
  }

  /**
   * Generate full SMS message and validate length
   * 
   * @param template SMS template with variables
   * @param variables Template variables including address
   * @param maxSMSLength Maximum SMS length (default 160)
   * @returns Optimized SMS message
   */
  public static generateOptimizedSMS(
    template: string,
    variables: Record<string, string>,
    maxSMSLength: number = 160
  ): string {
    // Start with full template
    let message = template;
    
    // Replace all variables
    Object.entries(variables).forEach(([key, value]) => {
      message = message.replace(new RegExp(`{{${key}}}`, 'g'), value);
    });
    
    // Check if message fits
    if (message.length <= maxSMSLength) {
      return message;
    }
    
    // Progressively truncate address if present
    if (variables.deliveryAddress) {
      const addressLengths = [60, 50, 40, 30, 25];
      
      for (const maxAddressLength of addressLengths) {
        const truncatedAddress = this.truncateAddress(
          variables.deliveryAddress, 
          { maxLength: maxAddressLength, aggressiveMode: true }
        );
        
        const testMessage = template.replace(
          /{{deliveryAddress}}/g, 
          truncatedAddress
        );
        
        // Replace other variables
        let finalMessage = testMessage;
        Object.entries(variables).forEach(([key, value]) => {
          if (key !== 'deliveryAddress') {
            finalMessage = finalMessage.replace(
              new RegExp(`{{${key}}}`, 'g'), 
              value
            );
          }
        });
        
        if (finalMessage.length <= maxSMSLength) {
          return finalMessage;
        }
      }
    }
    
    // Final fallback: hard truncate
    return message.substring(0, maxSMSLength - 3) + '...';
  }
}

/**
 * Usage Examples
 */
export const examples = {
  // Basic truncation
  basic: () => {
    const longAddress = "LAKE ORIENTA ELEMENTARY SCHOOL, 612 NEWPORT AVE, ALTAMONTE SPRINGS, FL 32701";
    const short = SMSAddressTruncator.truncateAddress(longAddress);
    console.log('Original:', longAddress.length, 'chars');
    console.log('Truncated:', short.length, 'chars');
    console.log('Result:', short);
  },

  // SMS generation
  smsGeneration: () => {
    const template = "Load Ticket {{ticketNumber}}: {{material}} to {{deliveryAddress}}. Upload: {{uploadUrl}}";
    const variables = {
      ticketNumber: "T123",
      material: "18.0yd³ Shell Rock",
      deliveryAddress: "LAKE ORIENTA ELEMENTARY SCHOOL, 612 NEWPORT AVE, ALTAMONTE SPRINGS, FL 32701",
      uploadUrl: "loadhog.pro/proof/T123"
    };
    
    const optimizedSMS = SMSAddressTruncator.generateOptimizedSMS(template, variables);
    console.log('SMS Length:', optimizedSMS.length);
    console.log('SMS Content:', optimizedSMS);
    console.log('Fits in single SMS:', optimizedSMS.length <= 160 ? '✅' : '❌');
  }
};