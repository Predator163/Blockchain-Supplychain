const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, '..', 'data', 'db.sqlite3'));

function init() {
  db.exec("PRAGMA foreign_keys = ON;");

  // ----------------- USERS -----------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      uid TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
  `);

  // ----------------- FARMERS -----------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS farmers (
      farmer_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      aadhaar_hash TEXT NOT NULL UNIQUE,
      ipfs_hash TEXT NOT NULL,
      phone_number TEXT,
      farm_name TEXT,
      farm_address TEXT,
      city TEXT,
      state TEXT,
      postal_code TEXT,
      agreed_to_terms INTEGER NOT NULL DEFAULT 0,
      agreed_to_privacy INTEGER NOT NULL DEFAULT 0,
      registered INTEGER NOT NULL DEFAULT 0,
      tx_hash TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_farmers_email ON farmers(email);
    CREATE INDEX IF NOT EXISTS idx_farmers_aadhaar_hash ON farmers(aadhaar_hash);
  `);

  // ----------------- LOTS -----------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS lots (
      lot_id TEXT PRIMARY KEY,
      crop TEXT NOT NULL,
      variety TEXT NOT NULL,
      farmer_id TEXT NOT NULL,
      aadhaar_hash TEXT NOT NULL,
      farmer_name TEXT NOT NULL,
      farmer_address TEXT NOT NULL,
      ipfs_hash TEXT NOT NULL,
      harvest_date TEXT NOT NULL,
      weight REAL NOT NULL,
      unit TEXT DEFAULT 'kg',
      certification TEXT DEFAULT 'none',
      quality_doc TEXT,
      tx_hash TEXT,
      FOREIGN KEY (farmer_id) REFERENCES farmers(farmer_id)
    );
    CREATE INDEX IF NOT EXISTS idx_lots_farmer_id ON lots(farmer_id);
  `);

  // ----------------- DISTRIBUTORS -----------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS distributors (
      distributor_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      location TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      ipfs_hash TEXT NOT NULL,
      license_number TEXT NOT NULL UNIQUE,
      tax_id TEXT NOT NULL UNIQUE,
      motor_carrier_number TEXT,
      refrigerated_cold_chain INTEGER NOT NULL DEFAULT 0,
      dry_goods INTEGER NOT NULL DEFAULT 0,
      bulk_transport INTEGER NOT NULL DEFAULT 0,
      last_mile_delivery INTEGER NOT NULL DEFAULT 0,
      storage_warehousing INTEGER NOT NULL DEFAULT 0,
      long_haul_transportation INTEGER NOT NULL DEFAULT 0,
      local_distribution INTEGER NOT NULL DEFAULT 0,
      cross_border_logistics INTEGER NOT NULL DEFAULT 0,
      company_legal_name TEXT,
      primary_contact_name TEXT,
      primary_contact_title TEXT,
      company_phone_number TEXT,
      company_headquarters_address TEXT,
      warehouse_locations TEXT,
      geographical_areas_serviced TEXT,
      tracking_capabilities INTEGER NOT NULL DEFAULT 0,
      registered INTEGER NOT NULL DEFAULT 0,
      tx_hash TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_distributors_email ON distributors(email);
    CREATE INDEX IF NOT EXISTS idx_distributors_tax_id ON distributors(tax_id);
    CREATE INDEX IF NOT EXISTS idx_distributors_license_number ON distributors(license_number);
  `);

  // ----------------- WHOLESALERS -----------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS wholesalers (
      wholesaler_id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      ipfs_hash TEXT NOT NULL,
      tax_id TEXT NOT NULL UNIQUE,
      aadhaar_number TEXT NOT NULL,
      aadhaar_hash TEXT NOT NULL UNIQUE,
      food_service_distributor INTEGER NOT NULL DEFAULT 0,
      cash_and_carry INTEGER NOT NULL DEFAULT 0,
      import_export_specialist INTEGER NOT NULL DEFAULT 0,
      regional_distributor INTEGER NOT NULL DEFAULT 0,
      fresh_produce INTEGER NOT NULL DEFAULT 0,
      dairy_eggs INTEGER NOT NULL DEFAULT 0,
      meat_poultry INTEGER NOT NULL DEFAULT 0,
      dry_goods_staples INTEGER NOT NULL DEFAULT 0,
      company_legal_name TEXT,
      primary_contact_name TEXT,
      primary_contact_title TEXT,
      company_phone_number TEXT,
      business_warehouse_address TEXT,
      city TEXT,
      state_province TEXT,
      postal_code TEXT,
      registered INTEGER NOT NULL DEFAULT 0,
      tx_hash TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_wholesalers_email ON wholesalers(email);
    CREATE INDEX IF NOT EXISTS idx_wholesalers_tax_id ON wholesalers(tax_id);
    CREATE INDEX IF NOT EXISTS idx_wholesalers_aadhaar_hash ON wholesalers(aadhaar_hash);
  `);

  // ----------------- RETAILERS -----------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS retailers (
      retailer_id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      store_chain_legal_name TEXT NOT NULL,
      store_number TEXT,
      primary_contact_name TEXT NOT NULL,
      store_phone_number TEXT NOT NULL,
      retailer_type TEXT,
      store_description TEXT,
      physical_store_address TEXT NOT NULL,
      city TEXT NOT NULL,
      state_province TEXT NOT NULL,
      postal_code TEXT NOT NULL,
      business_license_tax_id TEXT,
      aadhaar_hash TEXT NOT NULL UNIQUE,
      registered INTEGER NOT NULL DEFAULT 0,
      tx_hash TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_retailers_email ON retailers(email);
    CREATE INDEX IF NOT EXISTS idx_retailers_business_license_tax_id ON retailers(business_license_tax_id);
    CREATE INDEX IF NOT EXISTS idx_retailers_aadhaar_hash ON retailers(aadhaar_hash);
  `);

  // ----------------- TRANSFERS -----------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lot_id TEXT NOT NULL,
      from_address TEXT NOT NULL,
      to_address TEXT NOT NULL,
      price_per_kg REAL NOT NULL,
      weight REAL NOT NULL,
      timestamp TEXT NOT NULL,
      tx_hash TEXT,
      payment_id TEXT,
      payment_method TEXT,
      payment_status TEXT,
      distributor_id TEXT,
      retailer_id TEXT,
      FOREIGN KEY (lot_id) REFERENCES lots(lot_id),
      FOREIGN KEY (distributor_id) REFERENCES distributors(distributor_id),
      FOREIGN KEY (retailer_id) REFERENCES retailers(retailer_id)
    );
    CREATE INDEX IF NOT EXISTS idx_transfers_lot_id ON transfers(lot_id);
    CREATE INDEX IF NOT EXISTS idx_transfers_distributor_id ON transfers(distributor_id);
    CREATE INDEX IF NOT EXISTS idx_transfers_retailer_id ON transfers(retailer_id);
  `);

  // ----------------- QUALITY CHECKS -----------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS quality_checks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lot_id TEXT NOT NULL,
      ipfs_hash TEXT NOT NULL,
      grade TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      tx_hash TEXT,
      FOREIGN KEY (lot_id) REFERENCES lots(lot_id)
    );
    CREATE INDEX IF NOT EXISTS idx_quality_checks_lot_id ON quality_checks(lot_id);
  `);

  // ----------------- SALES -----------------
  db.exec(`
  CREATE TABLE IF NOT EXISTS sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lot_id TEXT NOT NULL,
    retailer_address TEXT NOT NULL,
    customer_email TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    tx_hash TEXT,
    payment_id TEXT,
    payment_method TEXT,
    payment_status TEXT,
    FOREIGN KEY (lot_id) REFERENCES lots(lot_id),
    FOREIGN KEY (customer_email) REFERENCES users(email)
  );
  CREATE INDEX IF NOT EXISTS idx_sales_lot_id ON sales(lot_id);
  CREATE INDEX IF NOT EXISTS idx_sales_customer_email ON sales(customer_email);
  CREATE INDEX IF NOT EXISTS idx_sales_retailer_address ON sales(retailer_address);
`);
}

module.exports = { db, init };