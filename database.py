import sqlite3
import os
import json

DB_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'voltspot.db')

def get_db_connection():
    conn = sqlite3.connect(DB_FILE)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    conn = get_db_connection()
    cursor = conn.cursor()
    
    # Create Users table
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            email TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            car_model TEXT,
            battery_capacity REAL DEFAULT 40.0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    
    # Create Stations (Bunks) table
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS stations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            latitude REAL NOT NULL,
            longitude REAL NOT NULL,
            address TEXT NOT NULL,
            connector_types TEXT NOT NULL, -- JSON string list: ["CCS2", "Type 2"]
            rate_per_kwh REAL NOT NULL,
            operating_hours TEXT DEFAULT '24/7',
            status TEXT DEFAULT 'Available', -- Available, Occupied, Maintenance
            phone TEXT,
            rating REAL DEFAULT 4.0
        )
    ''')
    
    # Create Bookings table
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS bookings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            station_id INTEGER NOT NULL,
            slot_time TEXT NOT NULL, -- Format: YYYY-MM-DD HH:MM
            connector_type TEXT NOT NULL,
            duration_hours REAL NOT NULL,
            estimated_cost REAL NOT NULL,
            status TEXT DEFAULT 'Active', -- Active, Completed, Cancelled
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users (id),
            FOREIGN KEY (station_id) REFERENCES stations (id)
        )
    ''')
    
    # Create Notifications table
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            title TEXT NOT NULL,
            message TEXT NOT NULL,
            is_read INTEGER DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    
    # Check if stations table is empty to seed initial data
    cursor.execute('SELECT COUNT(*) FROM stations')
    count = cursor.fetchone()[0]
    
    if count == 0:
        initial_stations = [
            {
                "name": "Tata Power EZ Charge - T. Nagar",
                "latitude": 13.0418,
                "longitude": 80.2341,
                "address": "Giri Road, T. Nagar, Chennai, Tamil Nadu 600017",
                "connector_types": json.dumps(["CCS2", "CHAdeMO"]),
                "rate_per_kwh": 18.5,
                "operating_hours": "24/7",
                "status": "Available",
                "phone": "+91 98765 43210",
                "rating": 4.6
            },
            {
                "name": "Ather Grid - Nungambakkam",
                "latitude": 13.0620,
                "longitude": 80.2520,
                "address": "Khader Nawaz Khan Road, Nungambakkam, Chennai, Tamil Nadu 600006",
                "connector_types": json.dumps(["Type 2"]),
                "rate_per_kwh": 15.0,
                "operating_hours": "08:00 AM - 11:00 PM",
                "status": "Available",
                "phone": "+91 98765 43211",
                "rating": 4.8
            },
            {
                "name": "Zeon Charging - Guindy",
                "latitude": 13.0112,
                "longitude": 80.2205,
                "address": "Mount Road, Guindy (Near Metro Station), Chennai, Tamil Nadu 600032",
                "connector_types": json.dumps(["CCS2", "Type 2"]),
                "rate_per_kwh": 22.0,
                "operating_hours": "24/7",
                "status": "Occupied",
                "phone": "+91 98765 43212",
                "rating": 4.7
            },
            {
                "name": "Jio-bp pulse - Alwarpet",
                "latitude": 13.0335,
                "longitude": 80.2515,
                "address": "TTK Road, Alwarpet, Chennai, Tamil Nadu 600018",
                "connector_types": json.dumps(["CCS2"]),
                "rate_per_kwh": 17.0,
                "operating_hours": "24/7",
                "status": "Available",
                "phone": "+91 98765 43213",
                "rating": 4.2
            },
            {
                "name": "Relux Charging Station - Adyar",
                "latitude": 13.0062,
                "longitude": 80.2574,
                "address": "Sardar Patel Road, Adyar, Chennai, Tamil Nadu 600020",
                "connector_types": json.dumps(["CCS2", "CHAdeMO"]),
                "rate_per_kwh": 19.5,
                "operating_hours": "24/7",
                "status": "Available",
                "phone": "+91 98765 43214",
                "rating": 4.5
            },
            {
                "name": "ChargeZone - Anna Nagar",
                "latitude": 13.0882,
                "longitude": 80.2118,
                "address": "2nd Avenue, Anna Nagar, Chennai, Tamil Nadu 600040",
                "connector_types": json.dumps(["CCS2", "Type 2"]),
                "rate_per_kwh": 16.5,
                "operating_hours": "06:00 AM - 10:00 PM",
                "status": "Available",
                "phone": "+91 98765 43215",
                "rating": 4.4
            },
            {
                "name": "Statiq Charging Station - Velachery",
                "latitude": 12.9802,
                "longitude": 80.2215,
                "address": "Velachery Main Road, Velachery, Chennai, Tamil Nadu 600042",
                "connector_types": json.dumps(["CCS2"]),
                "rate_per_kwh": 20.0,
                "operating_hours": "24/7",
                "status": "Maintenance",
                "phone": "+91 98765 43216",
                "rating": 3.9
            },
            {
                "name": "Shell Recharge - Mylapore",
                "latitude": 13.0355,
                "longitude": 80.2688,
                "address": "Royapettah High Road, Mylapore, Chennai, Tamil Nadu 600004",
                "connector_types": json.dumps(["Type 2", "CCS2"]),
                "rate_per_kwh": 21.0,
                "operating_hours": "24/7",
                "status": "Available",
                "phone": "+91 98765 43217",
                "rating": 4.6
            },
            {
                "name": "Kazam EV Bunk - Koyambedu",
                "latitude": 13.0725,
                "longitude": 80.2012,
                "address": "Poonamallee High Road, Koyambedu, Chennai, Tamil Nadu 600107",
                "connector_types": json.dumps(["Type 2"]),
                "rate_per_kwh": 14.5,
                "operating_hours": "07:00 AM - 11:00 PM",
                "status": "Available",
                "phone": "+91 98765 43218",
                "rating": 4.3
            },
            {
                "name": "E-Fill Charging - Saidapet",
                "latitude": 13.0215,
                "longitude": 80.2285,
                "address": "Anna Salai, Saidapet, Chennai, Tamil Nadu 600015",
                "connector_types": json.dumps(["CCS2"]),
                "rate_per_kwh": 18.0,
                "operating_hours": "24/7",
                "status": "Available",
                "phone": "+91 98765 43219",
                "rating": 4.1
            }
        ]
        
        for station in initial_stations:
            cursor.execute('''
                INSERT INTO stations (name, latitude, longitude, address, connector_types, rate_per_kwh, operating_hours, status, phone, rating)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ''', (
                station["name"],
                station["latitude"],
                station["longitude"],
                station["address"],
                station["connector_types"],
                station["rate_per_kwh"],
                station["operating_hours"],
                station["status"],
                station["phone"],
                station["rating"]
            ))
            
    conn.commit()
    conn.close()

if __name__ == '__main__':
    init_db()
    print("Database initialized successfully.")
