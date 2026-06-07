import urllib.request
import urllib.error
import json
import time

BASE_URL = "http://127.0.0.1:5000"

def make_request(path, method="GET", data=None):
    url = f"{BASE_URL}{path}"
    headers = {"Content-Type": "application/json"}
    req_data = json.dumps(data).encode('utf-8') if data else None
    
    req = urllib.request.Request(url, data=req_data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req) as response:
            res_data = response.read().decode('utf-8')
            return response.status, json.loads(res_data)
    except urllib.error.HTTPError as e:
        res_data = e.read().decode('utf-8')
        try:
            return e.code, json.loads(res_data)
        except:
            return e.code, res_data
    except Exception as e:
        return 500, str(e)

def run_tests():
    print("=== VOLTSPOT API ENDPOINTS VERIFICATION ===")
    
    # 1. Test Register
    print("\n1. Testing User Registration...")
    reg_data = {
        "username": "test_mca_user",
        "email": "mca_test@voltspot.com",
        "password": "mca_password123",
        "car_model": "Tata Nexon EV",
        "battery_capacity": 40.0
    }
    status, res = make_request("/api/register", "POST", reg_data)
    print(f"Status: {status}")
    print(f"Response: {res}")
    assert status == 200, "Registration failed"
    user_id = res["user"]["id"]
    
    # 2. Test Login
    print("\n2. Testing User Login...")
    login_data = {
        "username": "test_mca_user",
        "password": "mca_password123"
    }
    status, res = make_request("/api/login", "POST", login_data)
    print(f"Status: {status}")
    print(f"Response: {res}")
    assert status == 200, "Login failed"
    
    # 3. Test Retrieve Stations
    print("\n3. Testing Retrieve Charging Stations...")
    status, res = make_request("/api/stations")
    print(f"Status: {status}")
    print(f"Total Stations Found: {len(res)}")
    assert status == 200, "Retrieve stations failed"
    assert len(res) > 0, "No stations seeded"
    first_station_id = res[0]["id"]
    first_station_name = res[0]["name"]
    print(f"First Station: {first_station_name} (ID: {first_station_id})")
    
    # 4. Test Create Slot Booking
    print("\n4. Testing Slot Booking Creation...")
    booking_data = {
        "user_id": user_id,
        "station_id": first_station_id,
        "slot_time": "2026-06-08 14:00",
        "connector_type": "CCS2",
        "duration_hours": 1.5,
        "estimated_cost": 277.50
    }
    status, res = make_request("/api/bookings/create", "POST", booking_data)
    print(f"Status: {status}")
    print(f"Response: {res}")
    assert status == 200, "Booking creation failed"
    booking_id = res["booking_id"]
    
    # 5. Test Fetch Bookings for User
    print("\n5. Testing Fetch Bookings for User...")
    status, res = make_request(f"/api/bookings?user_id={user_id}")
    print(f"Status: {status}")
    print(f"Total Bookings Found: {len(res)}")
    assert status == 200, "Fetch bookings failed"
    assert len(res) == 1, "Expected exactly 1 booking"
    
    # 6. Test Fetch Notifications
    print("\n6. Testing Retrieve User Notifications...")
    status, res = make_request(f"/api/notifications?user_id={user_id}")
    print(f"Status: {status}")
    print(f"Notifications: {len(res)}")
    assert status == 200, "Retrieve notifications failed"
    
    # 7. Test Admin Telemetry Stats
    print("\n7. Testing Admin Panel Telemetry Stats...")
    status, res = make_request("/api/admin/stats")
    print(f"Status: {status}")
    print(f"Analytics Data: {res['cards']}")
    assert status == 200, "Retrieve admin stats failed"
    
    # 8. Test Simulated Bunk Status Changer
    print("\n8. Testing Bunk Status Updater...")
    status_data = {
        "station_id": first_station_id,
        "status": "Occupied"
    }
    status, res = make_request("/api/admin/station/update-status", "POST", status_data)
    print(f"Status: {status}")
    print(f"Response: {res}")
    assert status == 200, "Bunk status updater failed"
    
    # Verify change reflected in station list
    status, res = make_request("/api/stations")
    updated_station = next(s for s in res if s["id"] == first_station_id)
    print(f"Verified status for '{updated_station['name']}': {updated_station['status']}")
    assert updated_station["status"] == "Occupied", "Status update not reflected"
    
    # Reset status back to Available
    make_request("/api/admin/station/update-status", "POST", {"station_id": first_station_id, "status": "Available"})
    
    print("\n=== ALL ENDPOINTS SUCCESSFULLY VERIFIED ===")

if __name__ == "__main__":
    time.sleep(1) # wait briefly
    try:
        run_tests()
    except AssertionError as e:
        print(f"\nTEST FAILURE: {e}")
    except Exception as e:
        print(f"\nUNEXPECTED ERROR: {e}")
