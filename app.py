from flask import Flask, render_template, request, jsonify
import json
import os
import sqlite3
from database import init_db, get_db_connection

app = Flask(__name__)

# Ensure DB is initialized on startup
with app.app_context():
    init_db()

@app.route('/')
def index():
    return render_template('index.html')

# User Authentication API
@app.route('/api/register', methods=['POST'])
def register():
    data = request.get_json()
    username = data.get('username')
    email = data.get('email')
    password = data.get('password')
    car_model = data.get('car_model', '')
    battery_capacity = data.get('battery_capacity', 40.0)
    
    if not username or not email or not password:
        return jsonify({"success": False, "message": "All fields are required"}), 400
        
    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        cursor.execute(
            'INSERT INTO users (username, email, password, car_model, battery_capacity) VALUES (?, ?, ?, ?, ?)',
            (username, email, password, car_model, battery_capacity)
        )
        conn.commit()
        user_id = cursor.lastrowid
        return jsonify({
            "success": True,
            "message": "Registration successful!",
            "user": {
                "id": user_id,
                "username": username,
                "email": email,
                "car_model": car_model,
                "battery_capacity": battery_capacity
            }
        })
    except sqlite3.IntegrityError as e:
        if 'username' in str(e):
            return jsonify({"success": False, "message": "Username already exists"}), 400
        else:
            return jsonify({"success": False, "message": "Email already exists"}), 400
    finally:
        conn.close()

@app.route('/api/login', methods=['POST'])
def login():
    data = request.get_json()
    username = data.get('username')
    password = data.get('password')
    
    if not username or not password:
        return jsonify({"success": False, "message": "All fields are required"}), 400
        
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute('SELECT * FROM users WHERE username = ? AND password = ?', (username, password))
    user = cursor.fetchone()
    conn.close()
    
    if user:
        return jsonify({
            "success": True,
            "message": "Login successful!",
            "user": {
                "id": user['id'],
                "username": user['username'],
                "email": user['email'],
                "car_model": user['car_model'],
                "battery_capacity": user['battery_capacity']
            }
        })
    else:
        return jsonify({"success": False, "message": "Invalid username or password"}), 401

# Charging Stations API
@app.route('/api/stations', methods=['GET'])
def get_stations():
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute('SELECT * FROM stations')
    rows = cursor.fetchall()
    conn.close()
    
    stations = []
    for r in rows:
        stations.append({
            "id": r["id"],
            "name": r["name"],
            "latitude": r["latitude"],
            "longitude": r["longitude"],
            "address": r["address"],
            "connector_types": json.loads(r["connector_types"]),
            "rate_per_kwh": r["rate_per_kwh"],
            "operating_hours": r["operating_hours"],
            "status": r["status"],
            "phone": r["phone"],
            "rating": r["rating"]
        })
    return jsonify(stations)

# Bookings API
@app.route('/api/bookings', methods=['GET'])
def get_bookings():
    user_id = request.args.get('user_id')
    conn = get_db_connection()
    cursor = conn.cursor()
    
    if user_id:
        cursor.execute('''
            SELECT b.*, s.name as station_name, s.address as station_address
            FROM bookings b
            JOIN stations s ON b.station_id = s.id
            WHERE b.user_id = ?
            ORDER BY b.created_at DESC
        ''', (user_id,))
    else:
        cursor.execute('''
            SELECT b.*, s.name as station_name, s.address as station_address, u.username
            FROM bookings b
            JOIN stations s ON b.station_id = s.id
            JOIN users u ON b.user_id = u.id
            ORDER BY b.created_at DESC
        ''')
        
    rows = cursor.fetchall()
    conn.close()
    
    bookings = []
    for r in rows:
        booking = {
            "id": r["id"],
            "user_id": r["user_id"],
            "station_id": r["station_id"],
            "station_name": r["station_name"],
            "station_address": r["station_address"],
            "slot_time": r["slot_time"],
            "connector_type": r["connector_type"],
            "duration_hours": r["duration_hours"],
            "estimated_cost": r["estimated_cost"],
            "status": r["status"],
            "created_at": r["created_at"]
        }
        if not user_id:
            booking["username"] = r["username"]
        bookings.append(booking)
        
    return jsonify(bookings)

@app.route('/api/bookings/create', methods=['POST'])
def create_booking():
    data = request.get_json()
    user_id = data.get('user_id')
    station_id = data.get('station_id')
    slot_time = data.get('slot_time')
    connector_type = data.get('connector_type')
    duration_hours = float(data.get('duration_hours', 1.0))
    estimated_cost = float(data.get('estimated_cost', 0.0))
    
    if not user_id or not station_id or not slot_time or not connector_type:
        return jsonify({"success": False, "message": "Missing booking details"}), 400
        
    conn = get_db_connection()
    cursor = conn.cursor()
    
    try:
        # Check if station exists and status is Available
        cursor.execute('SELECT name, status FROM stations WHERE id = ?', (station_id,))
        station = cursor.fetchone()
        if not station:
            return jsonify({"success": False, "message": "Station not found"}), 404
            
        if station['status'] == 'Maintenance':
            return jsonify({"success": False, "message": "Station is undergoing maintenance"}), 400
            
        # Insert booking
        cursor.execute('''
            INSERT INTO bookings (user_id, station_id, slot_time, connector_type, duration_hours, estimated_cost, status)
            VALUES (?, ?, ?, ?, ?, ?, 'Active')
        ''', (user_id, station_id, slot_time, connector_type, duration_hours, estimated_cost))
        
        booking_id = cursor.lastrowid
        
        # Add system notification
        cursor.execute('''
            INSERT INTO notifications (user_id, title, message)
            VALUES (?, ?, ?)
        ''', (user_id, "Booking Confirmed", f"Slot reserved at {station['name']} for {slot_time}."))
        
        conn.commit()
        return jsonify({
            "success": True,
            "message": "Booking slot reserved successfully!",
            "booking_id": booking_id
        })
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500
    finally:
        conn.close()

@app.route('/api/bookings/cancel', methods=['POST'])
def cancel_booking():
    data = request.get_json()
    booking_id = data.get('booking_id')
    
    if not booking_id:
        return jsonify({"success": False, "message": "Booking ID required"}), 400
        
    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        # Get booking info
        cursor.execute('''
            SELECT b.*, s.name as station_name 
            FROM bookings b 
            JOIN stations s ON b.station_id = s.id 
            WHERE b.id = ?
        ''', (booking_id,))
        booking = cursor.fetchone()
        if not booking:
            return jsonify({"success": False, "message": "Booking not found"}), 404
            
        cursor.execute('UPDATE bookings SET status = "Cancelled" WHERE id = ?', (booking_id,))
        cursor.execute('''
            INSERT INTO notifications (user_id, title, message)
            VALUES (?, ?, ?)
        ''', (booking['user_id'], "Booking Cancelled", f"Reservation at {booking['station_name']} was cancelled."))
        
        conn.commit()
        return jsonify({"success": True, "message": "Booking cancelled successfully!"})
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500
    finally:
        conn.close()

# Notifications API
@app.route('/api/notifications', methods=['GET'])
def get_notifications():
    user_id = request.args.get('user_id')
    conn = get_db_connection()
    cursor = conn.cursor()
    if user_id:
        cursor.execute('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 15', (user_id,))
    else:
        cursor.execute('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 30')
    rows = cursor.fetchall()
    conn.close()
    
    notifications = []
    for r in rows:
        notifications.append({
            "id": r["id"],
            "user_id": r["user_id"],
            "title": r["title"],
            "message": r["message"],
            "is_read": r["is_read"],
            "created_at": r["created_at"]
        })
    return jsonify(notifications)

@app.route('/api/notifications/create', methods=['POST'])
def create_notification():
    data = request.get_json()
    user_id = data.get('user_id')
    title = data.get('title')
    message = data.get('message')
    
    if not title or not message:
        return jsonify({"success": False, "message": "Title and message are required"}), 400
        
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute('INSERT INTO notifications (user_id, title, message) VALUES (?, ?, ?)', (user_id, title, message))
    conn.commit()
    conn.close()
    return jsonify({"success": True, "message": "Notification generated."})

# Admin/Simulation APIs
@app.route('/api/admin/stats', methods=['GET'])
def get_admin_stats():
    conn = get_db_connection()
    cursor = conn.cursor()
    
    # 1. Card Stats
    cursor.execute('SELECT COUNT(*) FROM users')
    total_users = cursor.fetchone()[0]
    
    cursor.execute('SELECT COUNT(*) FROM bookings')
    total_bookings = cursor.fetchone()[0]
    
    cursor.execute('SELECT SUM(estimated_cost) FROM bookings WHERE status = "Active" OR status = "Completed"')
    total_revenue = cursor.fetchone()[0] or 0.0
    
    cursor.execute('SELECT COUNT(*) FROM stations WHERE status = "Available"')
    avail_stations = cursor.fetchone()[0]
    
    cursor.execute('SELECT COUNT(*) FROM stations WHERE status = "Occupied"')
    occ_stations = cursor.fetchone()[0]
    
    cursor.execute('SELECT COUNT(*) FROM stations')
    all_stations = cursor.fetchone()[0]
    
    # 2. Revenue breakdown by station for Chart.js
    cursor.execute('''
        SELECT s.name, SUM(b.estimated_cost) as revenue
        FROM bookings b
        JOIN stations s ON b.station_id = s.id
        WHERE b.status = "Active" OR b.status = "Completed"
        GROUP BY b.station_id
        ORDER BY revenue DESC
        LIMIT 5
    ''')
    revenue_chart = [{"name": r["name"], "value": r["revenue"]} for r in cursor.fetchall()]
    
    # 3. Bookings status distribution
    cursor.execute('SELECT status, COUNT(*) as count FROM bookings GROUP BY status')
    status_chart = [{"status": r["status"], "count": r["count"]} for r in cursor.fetchall()]
    
    conn.close()
    
    return jsonify({
        "cards": {
            "total_users": total_users,
            "total_bookings": total_bookings,
            "total_revenue": round(total_revenue, 2),
            "avail_stations": avail_stations,
            "occupied_stations": occ_stations,
            "all_stations": all_stations
        },
        "charts": {
            "revenue_by_station": revenue_chart,
            "booking_status": status_chart
        }
    })

@app.route('/api/admin/station/update-status', methods=['POST'])
def update_station_status():
    data = request.get_json()
    station_id = data.get('station_id')
    status = data.get('status') # Available, Occupied, Maintenance
    
    if not station_id or not status:
        return jsonify({"success": False, "message": "Station ID and status are required"}), 400
        
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute('UPDATE stations SET status = ? WHERE id = ?', (status, station_id))
    
    # Get station name
    cursor.execute('SELECT name FROM stations WHERE id = ?', (station_id,))
    station_name = cursor.fetchone()
    name_str = station_name['name'] if station_name else f"Station #{station_id}"
    
    # Broadcast global notification
    cursor.execute('''
        INSERT INTO notifications (user_id, title, message)
        VALUES (NULL, ?, ?)
    ''', ("Station Status Update", f"Charger bunk '{name_str}' is now {status}."))
    
    conn.commit()
    conn.close()
    return jsonify({"success": True, "message": f"Station status updated to {status}."})

@app.route('/api/admin/station/add', methods=['POST'])
def add_station():
    data = request.get_json()
    name = data.get('name')
    lat = float(data.get('latitude'))
    lng = float(data.get('longitude'))
    address = data.get('address')
    connector_types = data.get('connector_types') # list
    rate = float(data.get('rate_per_kwh'))
    hours = data.get('operating_hours', '24/7')
    phone = data.get('phone', '')
    
    if not name or not lat or not lng or not address or not connector_types or not rate:
        return jsonify({"success": False, "message": "Required fields missing"}), 400
        
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute('''
        INSERT INTO stations (name, latitude, longitude, address, connector_types, rate_per_kwh, operating_hours, status, phone, rating)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'Available', ?, 4.0)
    ''', (name, lat, lng, address, json.dumps(connector_types), rate, hours, phone))
    conn.commit()
    conn.close()
    return jsonify({"success": True, "message": f"Station '{name}' added successfully."})

@app.route('/api/admin/station/delete', methods=['POST'])
def delete_station():
    data = request.get_json()
    station_id = data.get('station_id')
    
    if not station_id:
        return jsonify({"success": False, "message": "Station ID required"}), 400
        
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute('DELETE FROM stations WHERE id = ?', (station_id,))
    conn.commit()
    conn.close()
    return jsonify({"success": True, "message": "Station deleted successfully."})

if __name__ == '__main__':
    app.run(debug=True, host='0.0.0.0', port=5000)
