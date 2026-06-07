// VoltSpot Core Frontend JavaScript

document.addEventListener('DOMContentLoaded', function () {
    // State management
    let currentUser = null;
    let stations = [];
    let currentStation = null; // Selected station
    let activeRouteLine = null;
    let userLocation = { lat: 13.0827, lng: 80.2707 }; // Simulated GPS Chennai Central
    let userMarker = null;
    let map = null;
    let markersGroup = {};
    let simulatedBattery = 80;
    let activeChargeTimer = null;
    let activeNavigationTimer = null;
    
    // Chart instances
    let revenueChartInstance = null;
    let statusChartInstance = null;

    // Initialize Lucide Icons
    lucide.createIcons();

    // Set default date in booking
    const today = new Date().toISOString().split('T')[0];
    document.getElementById('book-date').value = today;

    // Initialize Leaflet Map
    function initMap() {
        if (map) return;
        
        map = L.map('client-map', {
            zoomControl: false,
            attributionControl: false
        }).setView([userLocation.lat, userLocation.lng], 13);

        // Dark mode tile layer (CartoDB Dark Matter)
        L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
            maxZoom: 20
        }).addTo(map);

        // Custom Zoom Control at top-right
        L.control.zoom({
            position: 'topright'
        }).addTo(map);

        // Set up user marker (pulsing blue circle)
        const userIcon = L.divIcon({
            className: 'custom-div-icon',
            html: '<div class="map-marker-pin pin-user"></div>',
            iconSize: [18, 18],
            iconAnchor: [9, 9]
        });

        userMarker = L.marker([userLocation.lat, userLocation.lng], { icon: userIcon }).addTo(map);
        
        // Listen to map clicks to set simulated GPS from right panel if active
        map.on('click', function(e) {
            updateSimulatedGPS(e.latlng.lat, e.latlng.lng);
        });
    }

    // Haversine formula to calculate distance in km
    function getDistance(lat1, lon1, lat2, lon2) {
        const R = 6371; // Radius of earth in km
        const dLat = (lat2 - lat1) * Math.PI / 180;
        const dLon = (lon2 - lon1) * Math.PI / 180;
        const a = 
            Math.sin(dLat/2) * Math.sin(dLat/2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
            Math.sin(dLon/2) * Math.sin(dLon/2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
        return R * c;
    }

    // Fetch Charging Stations from Flask API
    function fetchStations(filterType = 'all', callback = null) {
        fetch('/api/stations')
            .then(res => res.json())
            .then(data => {
                stations = data;
                populateAdminStationSelect();
                renderMarkers(filterType);
                checkLowBatteryRecommendation();
                if (callback) callback();
            })
            .catch(err => showToast("Failed to fetch stations data", "error"));
    }

    // Render Station Markers on Map
    function renderMarkers(filterType = 'all') {
        // Clear existing markers
        for (let id in markersGroup) {
            map.removeLayer(markersGroup[id]);
        }
        markersGroup = {};

        stations.forEach(station => {
            // Filter logic
            const hasConnector = station.connector_types.includes(filterType);
            const matchesStatus = station.status === filterType;
            if (filterType !== 'all' && !hasConnector && !matchesStatus) {
                return;
            }

            // Create custom icon based on status
            let statusClass = 'pin-available';
            if (station.status === 'Occupied') statusClass = 'pin-occupied';
            else if (station.status === 'Maintenance') statusClass = 'pin-maintenance';

            const customIcon = L.divIcon({
                className: 'custom-div-icon',
                html: `<div class="map-marker-pin ${statusClass}"></div>`,
                iconSize: [24, 24],
                iconAnchor: [12, 24]
            });

            const marker = L.marker([station.latitude, station.longitude], { icon: customIcon });
            
            // Marker Click Event
            marker.on('click', () => {
                selectStation(station);
            });

            marker.addTo(map);
            markersGroup[station.id] = marker;
        });
    }

    // Select station and open Quick Card overlay
    function selectStation(station) {
        currentStation = station;
        
        // Calculate distance
        const dist = getDistance(userLocation.lat, userLocation.lng, station.latitude, station.longitude);
        
        document.getElementById('qc-name').innerText = station.name;
        document.getElementById('qc-address').innerText = station.address;
        document.getElementById('qc-distance').innerText = dist.toFixed(1);
        document.getElementById('qc-rating').innerText = station.rating.toFixed(1);
        document.getElementById('qc-rate').innerText = station.rate_per_kwh.toFixed(2);
        
        const statusPill = document.getElementById('qc-status');
        statusPill.innerText = station.status;
        statusPill.className = 'badge';
        if (station.status === 'Available') statusPill.classList.add('badge-success');
        else if (station.status === 'Occupied') statusPill.classList.add('badge-danger');
        else statusPill.classList.add('badge-warning');

        document.getElementById('station-quick-card').classList.remove('hidden');
        
        // Pan map slightly to center station
        map.panTo([station.latitude - 0.005, station.longitude]);
    }

    // Populate Details View
    function openStationDetails() {
        if (!currentStation) return;
        
        document.getElementById('detail-name').innerText = currentStation.name;
        document.getElementById('detail-address').innerText = currentStation.address;
        document.getElementById('detail-rate').innerText = currentStation.rate_per_kwh.toFixed(2);
        document.getElementById('detail-phone').innerText = currentStation.phone || "Not Available";
        
        // Status pill
        const statusPill = document.getElementById('detail-status-pill');
        statusPill.innerText = currentStation.status;
        statusPill.className = 'badge';
        if (currentStation.status === 'Available') statusPill.classList.add('badge-success');
        else if (currentStation.status === 'Occupied') statusPill.classList.add('badge-danger');
        else statusPill.classList.add('badge-warning');
        
        // Rating pill
        document.getElementById('detail-rating-pill').innerHTML = `<i data-lucide="star"></i> ${currentStation.rating.toFixed(1)}`;
        
        // Operating Hours
        document.getElementById('detail-hours-pill').innerHTML = `<i data-lucide="clock"></i> ${currentStation.operating_hours}`;
        
        // Connectors tags list
        const connectorList = document.getElementById('detail-connectors');
        connectorList.innerHTML = '';
        currentStation.connector_types.forEach(c => {
            const span = document.createElement('span');
            span.className = 'connector-tag';
            span.innerText = `${c} ${c === 'CCS2' ? '(DC Fast)' : '(AC)'}`;
            connectorList.appendChild(span);
        });

        // Hide navigation instruct on details reopen
        document.getElementById('nav-instructions-box').classList.add('hidden');
        document.getElementById('btn-detail-navigate').innerHTML = `<i data-lucide="navigation"></i> Start Route`;

        switchView('screen-station-detail');
        lucide.createIcons();
    }

    // Navigation path simulation using Leaflet
    function simulateNavigation() {
        if (!currentStation) return;
        
        // Cancel existing navigation if running
        if (activeNavigationTimer) {
            clearInterval(activeNavigationTimer);
            activeNavigationTimer = null;
        }

        // Draw simple path on map
        if (activeRouteLine) {
            map.removeLayer(activeRouteLine);
        }

        // Create direct route (can add a few zigzag points to make it realistic)
        const latDelta = (currentStation.latitude - userLocation.lat) / 10;
        const lngDelta = (currentStation.longitude - userLocation.lng) / 10;
        const pathPoints = [];
        
        for (let i = 0; i <= 10; i++) {
            // Introduce slight zig-zag for map aesthetic
            const noiseLat = i > 0 && i < 10 ? (Math.random() - 0.5) * 0.001 : 0;
            const noiseLng = i > 0 && i < 10 ? (Math.random() - 0.5) * 0.001 : 0;
            pathPoints.push([
                userLocation.lat + (latDelta * i) + noiseLat,
                userLocation.lng + (lngDelta * i) + noiseLng
            ]);
        }

        activeRouteLine = L.polyline(pathPoints, {
            color: '#06b6d4',
            weight: 4,
            opacity: 0.8,
            dashArray: '8, 8'
        }).addTo(map);

        // Calculate distance and time
        const dist = getDistance(userLocation.lat, userLocation.lng, currentStation.latitude, currentStation.longitude);
        const estTimeMins = Math.round(dist * 2.5); // Simulate 2.5 mins per km

        document.getElementById('nav-dist-val').innerText = dist.toFixed(1);
        document.getElementById('nav-time-val').innerText = estTimeMins;
        document.getElementById('nav-instructions-box').classList.remove('hidden');

        // Start animating progress bar to simulate traveling
        let progress = 0;
        const fillBar = document.getElementById('nav-progress-fill');
        const navBtn = document.getElementById('btn-detail-navigate');
        navBtn.innerHTML = `<i class="animate-spin" data-lucide="loader"></i> Navigating...`;
        lucide.createIcons();

        activeNavigationTimer = setInterval(() => {
            progress += 10;
            fillBar.style.width = `${progress}%`;
            
            // Move simulated user position closer
            const index = Math.round((progress / 100) * 10);
            if (pathPoints[index]) {
                userLocation.lat = pathPoints[index][0];
                userLocation.lng = pathPoints[index][1];
                userMarker.setLatLng([userLocation.lat, userLocation.lng]);
                document.getElementById('sim-lat').innerText = userLocation.lat.toFixed(5);
                document.getElementById('sim-lng').innerText = userLocation.lng.toFixed(5);
            }

            if (progress >= 100) {
                clearInterval(activeNavigationTimer);
                activeNavigationTimer = null;
                navBtn.innerHTML = `<i data-lucide="check-circle2"></i> Arrived!`;
                showToast(`You have arrived at ${currentStation.name}`, "success");
                
                // Add notifications log
                createSystemNotification("Navigation Arrived", `Successfully arrived at ${currentStation.name}.`);
                
                lucide.createIcons();
                
                // Remove route line after delay
                setTimeout(() => {
                    if (activeRouteLine) {
                        map.removeLayer(activeRouteLine);
                        activeRouteLine = null;
                    }
                }, 3000);
            }
        }, 800);
    }

    // Populate Booking Screen
    function openBookingScreen() {
        if (!currentStation) return;
        if (currentStation.status === 'Maintenance') {
            showToast("Bunk undergoing maintenance. Cannot book now.", "error");
            return;
        }

        document.getElementById('book-station-name').innerText = currentStation.name;
        document.getElementById('book-base-rate').innerText = currentStation.rate_per_kwh.toFixed(2);
        
        // Populating radio connectors options
        const container = document.getElementById('book-connector-select');
        container.innerHTML = '';
        
        currentStation.connector_types.forEach((connector, index) => {
            const div = document.createElement('div');
            div.className = `connector-radio ${index === 0 ? 'selected' : ''}`;
            div.innerHTML = `
                <div class="connector-radio-left">
                    <input type="radio" name="book-connector" value="${connector}" ${index === 0 ? 'checked' : ''}>
                    <span>${connector}</span>
                </div>
                <span class="connector-speed-tag">${connector === 'CCS2' ? '50 kW Fast' : '22 kW AC'}</span>
            `;
            
            div.addEventListener('click', () => {
                document.querySelectorAll('.connector-radio').forEach(r => r.classList.remove('selected'));
                div.classList.add('selected');
                div.querySelector('input').checked = true;
                calculateBookingCost();
            });
            
            container.appendChild(div);
        });

        calculateBookingCost();
        switchView('screen-booking');
    }

    // Calculate booking cost based on selections
    function calculateBookingCost() {
        const duration = parseFloat(document.getElementById('book-duration').value);
        const connector = document.querySelector('input[name="book-connector"]:checked')?.value || 'Type 2';
        
        // Estimate energy based on charger speed (CCS2: 30kW avg, Type 2: 11kW avg)
        const speed = connector === 'CCS2' ? 30 : 11;
        const energy = speed * duration;
        
        const rate = currentStation.rate_per_kwh;
        const total = energy * rate;
        
        document.getElementById('book-duration-display').innerText = `${duration.toFixed(1)} ${duration === 1 ? 'Hour' : 'Hours'}`;
        document.getElementById('book-energy-transfer').innerText = energy.toFixed(1);
        document.getElementById('book-total-cost').innerText = total.toFixed(2);
    }

    // Duration slider listener
    document.getElementById('book-duration').addEventListener('input', calculateBookingCost);

    // Confirm Booking API submission
    document.getElementById('btn-booking-confirm').addEventListener('click', function () {
        if (!currentUser) {
            showToast("Please login first to reserve slots", "error");
            switchView('screen-auth');
            return;
        }

        const date = document.getElementById('book-date').value;
        const time = document.getElementById('book-time').value;
        const slot_time = `${date} ${time}`;
        
        const connector_type = document.querySelector('input[name="book-connector"]:checked').value;
        const duration_hours = parseFloat(document.getElementById('book-duration').value);
        const estimated_cost = parseFloat(document.getElementById('book-total-cost').innerText);

        const bookingData = {
            user_id: currentUser.id,
            station_id: currentStation.id,
            slot_time: slot_time,
            connector_type: connector_type,
            duration_hours: duration_hours,
            estimated_cost: estimated_cost
        };

        fetch('/api/bookings/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(bookingData)
        })
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                showToast("Slot reserved successfully!", "success");
                
                // If the user books at an occupied or maintenance station, let's notify they can navigate once available, 
                // but our API already handles block check.
                
                // Fetch recent user bookings and redirect
                fetchUserBookings();
                switchView('screen-my-bookings');
                
                // Fetch admin telemetry statistics since booking counts updated
                fetchAdminStats();
            } else {
                showToast(data.message, "error");
            }
        })
        .catch(err => showToast("Booking submission failed", "error"));
    });

    // Fetch User Bookings
    function fetchUserBookings() {
        if (!currentUser) return;
        
        fetch(`/api/bookings?user_id=${currentUser.id}`)
            .then(res => res.json())
            .then(data => {
                const listContainer = document.getElementById('my-bookings-list');
                listContainer.innerHTML = '';
                
                if (data.length === 0) {
                    listContainer.innerHTML = `
                        <div class="empty-state">
                            <i data-lucide="calendar-x"></i>
                            <p>No reservations made yet.</p>
                        </div>
                    `;
                    lucide.createIcons();
                    return;
                }
                
                data.forEach(b => {
                    const card = document.createElement('div');
                    card.className = 'booking-item-card';
                    
                    let statusBadge = `<span class="badge badge-success">${b.status}</span>`;
                    if (b.status === 'Cancelled') statusBadge = `<span class="badge badge-danger">${b.status}</span>`;
                    else if (b.status === 'Completed') statusBadge = `<span class="badge badge-info">${b.status}</span>`;
                    
                    // Show charge button only for Active bookings
                    const actionBtn = b.status === 'Active' 
                        ? `<button class="btn btn-primary btn-sm btn-start-charge" data-id="${b.id}" data-station="${b.station_name}" data-capacity="${currentUser.battery_capacity}">
                             <i data-lucide="zap"></i> Charge Now
                           </button>
                           <button class="btn btn-secondary btn-sm btn-cancel-booking" data-id="${b.id}">
                             Cancel
                           </button>`
                        : '';

                    card.innerHTML = `
                        <div class="bi-header">
                            <h4>${b.station_name}</h4>
                            ${statusBadge}
                        </div>
                        <div class="bi-body">
                            <span><i data-lucide="clock" class="w-3 h-3 inline"></i> ${b.slot_time}</span>
                            <span>Connector: ${b.connector_type} (${b.duration_hours}h)</span>
                            <span class="text-muted">${b.station_address}</span>
                        </div>
                        <div class="bi-footer">
                            <span class="bi-cost">₹${b.estimated_cost.toFixed(2)}</span>
                            <div class="button-group">
                                ${actionBtn}
                            </div>
                        </div>
                    `;
                    
                    // Hook up cancel listener
                    if (b.status === 'Active') {
                        card.querySelector('.btn-cancel-booking').addEventListener('click', function() {
                            cancelBooking(b.id);
                        });
                        card.querySelector('.btn-start-charge').addEventListener('click', function() {
                            startChargingSession(b.station_name, b.duration_hours, b.estimated_cost);
                        });
                    }
                    
                    listContainer.appendChild(card);
                });
                lucide.createIcons();
            });
    }

    // Cancel Booking
    function cancelBooking(bookingId) {
        if (!confirm("Are you sure you want to cancel this slot reservation?")) return;
        
        fetch('/api/bookings/cancel', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ booking_id: bookingId })
        })
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                showToast("Reservation cancelled", "success");
                fetchUserBookings();
                fetchAdminStats();
            } else {
                showToast(data.message, "error");
            }
        });
    }

    // Charging Session Simulation
    function startChargingSession(stationName, duration, cost) {
        switchView('screen-charging-session');
        
        let chargePct = simulatedBattery;
        document.getElementById('charging-pct-large').innerText = `${chargePct}%`;
        document.getElementById('battery-fill-level').style.height = `${chargePct}%`;
        
        let energyDelivered = 0;
        let costAccrued = 0;
        
        const maxChargeTime = duration * 60; // total simulated minutes
        let timeRemainingSeconds = Math.round(duration * 20); // Scale down time for demo: 20s per hr
        
        document.getElementById('charge-delivered').innerText = "0.00";
        document.getElementById('charge-cost').innerText = "0.00";
        
        if (activeChargeTimer) clearInterval(activeChargeTimer);
        
        activeChargeTimer = setInterval(() => {
            timeRemainingSeconds--;
            
            // Increment battery pct
            if (chargePct < 100) {
                chargePct += 2;
                if (chargePct > 100) chargePct = 100;
            }
            
            // Update battery sliders globally
            simulatedBattery = chargePct;
            document.getElementById('sim-battery-slider').value = chargePct;
            document.getElementById('sim-battery-pct-val').innerText = `${chargePct}%`;
            document.getElementById('screen-battery-pct').innerText = `${chargePct}%`;
            
            // Adjust battery icon
            let batteryIcon = 'battery';
            if (chargePct > 80) batteryIcon = 'battery';
            else if (chargePct > 20) batteryIcon = 'battery-charging'; // active charging indicator
            else batteryIcon = 'battery-low';
            
            // Energy and cost increments
            energyDelivered += (duration * 15) / 10; // dummy speed increment
            costAccrued = energyDelivered * (cost / (duration * 15));
            
            // Update screen elements
            document.getElementById('charging-pct-large').innerText = `${chargePct}%`;
            document.getElementById('battery-fill-level').style.height = `${chargePct}%`;
            document.getElementById('charge-delivered').innerText = energyDelivered.toFixed(2);
            document.getElementById('charge-cost').innerText = costAccrued.toFixed(2);
            
            // Format time left
            const hrs = Math.floor(timeRemainingSeconds / 3600);
            const mins = Math.floor((timeRemainingSeconds % 3600) / 60);
            const secs = timeRemainingSeconds % 60;
            document.getElementById('charge-time-left').innerText = 
                `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
            
            // Trigger low battery alerts reset if we charged past 20%
            if (chargePct >= 20) {
                document.getElementById('low-battery-banner').classList.add('hidden');
            }

            if (timeRemainingSeconds <= 0 || chargePct >= 100) {
                clearInterval(activeChargeTimer);
                activeChargeTimer = null;
                showToast("Charging session complete! Battery at 100%.", "success");
                
                // Trigger notification in backend
                createSystemNotification("Charging Completed", "Your electric vehicle is fully charged. Total cost: ₹" + cost.toFixed(2));
                
                // Return to map dashboard
                switchView('screen-map-dashboard');
                fetchUserBookings();
            }
        }, 1000);
    }

    // Stop Charging button
    document.getElementById('btn-stop-charging').addEventListener('click', function () {
        if (activeChargeTimer) {
            clearInterval(activeChargeTimer);
            activeChargeTimer = null;
            showToast("Charging stopped by user.", "warning");
            createSystemNotification("Charging Terminated", "Session ended manually at " + simulatedBattery + "%.");
            switchView('screen-map-dashboard');
            fetchUserBookings();
        }
    });

    // Simulated Notifications Trigger
    function createSystemNotification(title, message) {
        if (!currentUser) return;
        
        fetch('/api/notifications/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                user_id: currentUser.id,
                title: title,
                message: message
            })
        })
        .then(() => {
            fetchNotifications();
        });
    }

    // Fetch Notifications
    function fetchNotifications() {
        if (!currentUser) return;
        
        fetch(`/api/notifications?user_id=${currentUser.id}`)
            .then(res => res.json())
            .then(data => {
                const list = document.getElementById('client-notifications-list');
                list.innerHTML = '';
                
                if (data.length === 0) {
                    list.innerHTML = `
                        <div class="empty-state">
                            <i data-lucide="bell-off"></i>
                            <p>No alerts or notifications.</p>
                        </div>
                    `;
                    lucide.createIcons();
                    return;
                }
                
                // Check if any unread to show badge dot
                const hasUnread = data.some(n => n.is_read === 0);
                const badge = document.getElementById('notif-badge-dot');
                if (hasUnread) {
                    badge.classList.remove('hidden');
                } else {
                    badge.classList.add('hidden');
                }

                data.forEach(n => {
                    const timeStr = new Date(n.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                    
                    const div = document.createElement('div');
                    div.className = `notif-item ${n.is_read === 0 ? 'unread' : ''}`;
                    div.innerHTML = `
                        <div class="notif-icon">
                            <i data-lucide="zap"></i>
                        </div>
                        <div class="notif-content">
                            <h4>${n.title}</h4>
                            <p>${n.message}</p>
                            <span class="notif-time">${timeStr}</span>
                        </div>
                    `;
                    list.appendChild(div);
                });
                lucide.createIcons();
            });
    }

    // Toast Alert notification helper in phone mockup
    function showToast(message, type = "success") {
        const container = document.getElementById('phone-toast-container');
        const toast = document.createElement('div');
        toast.className = `phone-toast ${type === 'error' ? 'toast-error' : (type === 'warning' ? 'toast-error' : 'toast-success')}`;
        
        let iconName = 'check-circle';
        if (type === 'error') iconName = 'alert-octagon';
        else if (type === 'warning') iconName = 'alert-triangle';

        toast.innerHTML = `
            <i data-lucide="${iconName}"></i>
            <span>${message}</span>
        `;
        container.appendChild(toast);
        lucide.createIcons();

        // Remove after 3 seconds
        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateY(-20px)';
            toast.style.transition = 'all 0.3s ease';
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    }

    // Navigation Switch View Router
    function switchView(targetScreenId) {
        document.querySelectorAll('.screen-view').forEach(view => {
            view.classList.remove('active-view');
        });
        
        const activeScreen = document.getElementById(targetScreenId);
        if (activeScreen) {
            activeScreen.classList.add('active-view');
        }

        // Hide or show bottom tab bar
        const tabBar = document.getElementById('phone-tab-bar');
        const hideOnScreens = ['screen-auth', 'screen-charging-session'];
        if (hideOnScreens.includes(targetScreenId)) {
            tabBar.classList.add('hidden');
        } else {
            tabBar.classList.remove('hidden');
        }
    }

    // Wire up screen tabs clicks
    document.querySelectorAll('.tab-item').forEach(tab => {
        tab.addEventListener('click', function () {
            document.querySelectorAll('.tab-item').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            
            const targetScreen = tab.getAttribute('data-target');
            switchView(targetScreen);

            // Refreshes
            if (targetScreen === 'screen-map-dashboard') {
                setTimeout(() => map.invalidateSize(), 100);
            } else if (targetScreen === 'screen-my-bookings') {
                fetchUserBookings();
            } else if (targetScreen === 'screen-notifications') {
                fetchNotifications();
            }
        });
    });

    // Screen navigation back buttons
    document.getElementById('btn-detail-back').addEventListener('click', () => {
        switchView('screen-map-dashboard');
        document.getElementById('station-quick-card').classList.add('hidden');
    });

    document.getElementById('btn-booking-back').addEventListener('click', () => {
        switchView('screen-station-detail');
    });

    // Quick Card clicks
    document.getElementById('btn-qc-details').addEventListener('click', openStationDetails);
    document.getElementById('btn-qc-navigate').addEventListener('click', () => {
        openStationDetails();
        simulateNavigation();
    });

    document.getElementById('btn-detail-book').addEventListener('click', openBookingScreen);
    document.getElementById('btn-detail-navigate').addEventListener('click', simulateNavigation);

    // Auth screen switch forms
    document.getElementById('switch-to-register').addEventListener('click', () => {
        document.getElementById('login-form-container').classList.add('hidden');
        document.getElementById('register-form-container').classList.remove('hidden');
    });

    document.getElementById('switch-to-login').addEventListener('click', () => {
        document.getElementById('register-form-container').classList.add('hidden');
        document.getElementById('login-form-container').classList.remove('hidden');
    });

    // Registration AJAX API
    document.getElementById('btn-register').addEventListener('click', function () {
        const username = document.getElementById('reg-username').value;
        const email = document.getElementById('reg-email').value;
        const password = document.getElementById('reg-password').value;
        const car_model = document.getElementById('reg-car').value;
        const battery_capacity = parseFloat(document.getElementById('reg-battery').value);

        if (!username || !email || !password) {
            showToast("Please fill all required registration fields", "error");
            return;
        }

        fetch('/api/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                username, email, password, car_model, battery_capacity
            })
        })
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                showToast("Account created! Please Sign In.", "success");
                document.getElementById('register-form-container').classList.add('hidden');
                document.getElementById('login-form-container').classList.remove('hidden');
            } else {
                showToast(data.message, "error");
            }
        });
    });

    // Login AJAX API
    document.getElementById('btn-login').addEventListener('click', function () {
        const username = document.getElementById('login-username').value;
        const password = document.getElementById('login-password').value;

        if (!username || !password) {
            showToast("Enter username and password", "error");
            return;
        }

        fetch('/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        })
        .then(res => {
            if (!res.ok) {
                throw new Error("Invalid username or password");
            }
            return res.json();
        })
        .then(data => {
            if (data.success) {
                currentUser = data.user;
                showToast(`Welcome back, ${currentUser.username}!`, "success");
                
                // Populate Profile View
                document.getElementById('profile-username').innerText = currentUser.username;
                document.getElementById('profile-email').innerText = currentUser.email;
                document.getElementById('profile-car-model').innerText = currentUser.car_model || "Generic EV";
                document.getElementById('profile-battery-cap').innerText = currentUser.battery_capacity;
                
                // Initialize map
                switchView('screen-map-dashboard');
                initMap();
                
                // Fetch stations & notifications
                fetchStations();
                fetchNotifications();
                
                // Fetch adminstats
                fetchAdminStats();
            }
        })
        .catch(err => {
            showToast(err.message, "error");
        });
    });

    // Logout
    document.getElementById('btn-logout').addEventListener('click', () => {
        currentUser = null;
        switchView('screen-auth');
        showToast("Logged out successfully", "success");
    });

    // Map Search & Filter Implementation
    document.getElementById('search-input').addEventListener('input', function (e) {
        const query = e.target.value.toLowerCase().trim();
        const clearBtn = document.getElementById('btn-clear-search');
        
        if (query) {
            clearBtn.classList.remove('hidden');
        } else {
            clearBtn.classList.add('hidden');
        }

        stations.forEach(station => {
            const marker = markersGroup[station.id];
            if (!marker) return;

            const matches = station.name.toLowerCase().includes(query) || station.address.toLowerCase().includes(query);
            if (matches) {
                marker.addTo(map);
            } else {
                map.removeLayer(marker);
            }
        });
    });

    document.getElementById('btn-clear-search').addEventListener('click', function () {
        const input = document.getElementById('search-input');
        input.value = '';
        this.classList.add('hidden');
        renderMarkers();
    });

    // Filter pills clicks
    document.querySelectorAll('.filters-pills .pill').forEach(pill => {
        pill.addEventListener('click', function () {
            document.querySelectorAll('.filters-pills .pill').forEach(p => p.classList.remove('active'));
            pill.classList.add('active');
            
            const filter = pill.getAttribute('data-filter');
            renderMarkers(filter);
        });
    });

    // --- TELEMETRY / SIMULATION CONTROLS (Right Panel) ---

    // 1. Battery Slider Live Updates
    const batterySlider = document.getElementById('sim-battery-slider');
    const batteryPctVal = document.getElementById('sim-battery-pct-val');

    batterySlider.addEventListener('input', function (e) {
        simulatedBattery = parseInt(e.target.value);
        updateMockBatteryUI();
    });

    function updateMockBatteryUI() {
        batteryPctVal.innerText = `${simulatedBattery}%`;
        document.getElementById('screen-battery-pct').innerText = `${simulatedBattery}%`;
        document.getElementById('screen-battery-pct').style.color = simulatedBattery < 20 ? '#ef4444' : '#f3f4f6';
        
        // Update battery icon status
        const iconEl = document.getElementById('screen-battery-icon');
        iconEl.removeAttribute('data-lucide');
        if (simulatedBattery > 80) iconEl.setAttribute('data-lucide', 'battery');
        else if (simulatedBattery > 20) iconEl.setAttribute('data-lucide', 'battery-charging');
        else iconEl.setAttribute('data-lucide', 'battery-low');
        lucide.createIcons();

        checkLowBatteryRecommendation();
    }

    // Trigger Force Low Battery (15%)
    document.getElementById('btn-sim-quick-drop').addEventListener('click', () => {
        simulatedBattery = 15;
        batterySlider.value = 15;
        updateMockBatteryUI();
    });

    // Refuel to 100%
    document.getElementById('btn-sim-charge-full').addEventListener('click', () => {
        simulatedBattery = 100;
        batterySlider.value = 100;
        updateMockBatteryUI();
    });

    // Low Battery Notification Finder Logic
    function checkLowBatteryRecommendation() {
        const banner = document.getElementById('low-battery-banner');
        if (simulatedBattery < 20 && stations.length > 0) {
            document.getElementById('alert-battery-val').innerText = simulatedBattery;
            banner.classList.remove('hidden');
            
            // Generate push toast only once when entering threshold
            if (simulatedBattery === 19 || simulatedBattery === 15) {
                showToast("Low Battery Warning! Find nearest bunk to recharge.", "warning");
                createSystemNotification("Low Battery Alert", `Battery drops to ${simulatedBattery}%. Bunk routing recommended.`);
            }
        } else {
            banner.classList.add('hidden');
        }
    }

    // Hook Find button in alert banner to route to nearest AVAILABLE station
    document.getElementById('btn-find-closest').addEventListener('click', function () {
        let nearestStation = null;
        let minDistance = Infinity;

        stations.forEach(s => {
            if (s.status === 'Available') {
                const dist = getDistance(userLocation.lat, userLocation.lng, s.latitude, s.longitude);
                if (dist < minDistance) {
                    minDistance = dist;
                    nearestStation = s;
                }
            }
        });

        if (nearestStation) {
            showToast(`Closest Available Bunk: ${nearestStation.name} (${minDistance.toFixed(1)} km)`, "success");
            selectStation(nearestStation);
            openStationDetails();
            simulateNavigation();
        } else {
            showToast("No available stations found nearby!", "warning");
        }
    });

    // 2. Simulated User Location (GPS Presets)
    document.querySelectorAll('.btn-preset').forEach(btn => {
        btn.addEventListener('click', function () {
            document.querySelectorAll('.btn-preset').forEach(b => b.classList.remove('active'));
            this.classList.add('active');
            
            const lat = parseFloat(this.getAttribute('data-lat'));
            const lng = parseFloat(this.getAttribute('data-lng'));
            
            updateSimulatedGPS(lat, lng);
        });
    });

    function updateSimulatedGPS(lat, lng) {
        userLocation.lat = lat;
        userLocation.lng = lng;
        
        document.getElementById('sim-lat').innerText = lat.toFixed(5);
        document.getElementById('sim-lng').innerText = lng.toFixed(5);

        if (userMarker) {
            userMarker.setLatLng([lat, lng]);
            map.setView([lat, lng], 13);
        }

        // Recalculate quick card distance if open
        if (currentStation) {
            const dist = getDistance(lat, lng, currentStation.latitude, currentStation.longitude);
            document.getElementById('qc-distance').innerText = dist.toFixed(1);
        }

        // Redraw active navigation line if running
        if (activeRouteLine) {
            simulateNavigation();
        }

        showToast("GPS Simulated Location Updated", "success");
        checkLowBatteryRecommendation();
    }

    // 3. Charger Status Simulator Select dropdown populator
    function populateAdminStationSelect() {
        const select = document.getElementById('sim-station-select');
        select.innerHTML = '';
        stations.forEach(s => {
            const opt = document.createElement('option');
            opt.value = s.id;
            opt.innerText = s.name;
            select.appendChild(opt);
        });
    }

    // Trigger Admin Status Update API
    document.getElementById('btn-update-sim-status').addEventListener('click', function () {
        const stationId = parseInt(document.getElementById('sim-station-select').value);
        const status = document.querySelector('input[name="sim-status"]:checked').value;

        fetch('/api/admin/station/update-status', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ station_id: stationId, status: status })
        })
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                showToast("Station status updated", "success");
                // Refresh list and map
                fetchStations();
                fetchNotifications();
                fetchAdminStats();
            }
        });
    });


    // --- ADMIN ANALYTICS & STATS / DATABASE ---

    // Switch right panel subtabs
    document.querySelectorAll('.admin-tab').forEach(tab => {
        tab.addEventListener('click', function () {
            document.querySelectorAll('.admin-tab').forEach(t => t.classList.remove('active'));
            this.classList.add('active');

            const targetId = this.getAttribute('data-admin-target');
            document.querySelectorAll('.admin-tab-content').forEach(c => c.classList.remove('active'));
            document.getElementById(targetId).classList.add('active');

            if (targetId === 'admin-analytics') {
                fetchAdminStats();
            } else if (targetId === 'admin-database') {
                fetchAdminBookingsTable();
            }
        });
    });

    // Fetch and populate Admin metrics cards
    function fetchAdminStats() {
        fetch('/api/admin/stats')
            .then(res => res.json())
            .then(data => {
                // Populate metrics cards
                document.getElementById('metric-users').innerText = data.cards.total_users;
                document.getElementById('metric-bookings').innerText = data.cards.total_bookings;
                document.getElementById('metric-revenue').innerText = `₹${data.cards.total_revenue.toFixed(2)}`;
                document.getElementById('metric-occupancy').innerText = `${data.cards.avail_stations} / ${data.cards.all_stations}`;

                // Instantiate/Refresh Charts
                renderRevenueChart(data.charts.revenue_by_station);
                renderStatusChart(data.charts.booking_status);
            });
    }

    // Render Peak Load Revenue charts (Chart.js)
    function renderRevenueChart(chartData) {
        const ctx = document.getElementById('revenueChart').getContext('2d');
        
        const labels = chartData.map(c => c.name);
        const values = chartData.map(c => c.value);

        if (revenueChartInstance) {
            revenueChartInstance.destroy();
        }

        revenueChartInstance = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Revenue (₹)',
                    data: values,
                    backgroundColor: 'rgba(6, 182, 212, 0.6)',
                    borderColor: 'rgba(6, 182, 212, 1)',
                    borderWidth: 1,
                    borderRadius: 4
                }]
            },
            options: {
                responsive: true,
                indexAxis: 'y', // Horizontal bar chart
                plugins: {
                    legend: { display: false }
                },
                scales: {
                    x: {
                        grid: { color: 'rgba(255, 255, 255, 0.05)' },
                        ticks: { color: '#9ca3af' }
                    },
                    y: {
                        grid: { display: false },
                        ticks: { color: '#9ca3af', font: { size: 10 } }
                    }
                }
            }
        });
    }

    function renderStatusChart(chartData) {
        const ctx = document.getElementById('statusChart').getContext('2d');
        
        const labels = chartData.map(c => c.status);
        const values = chartData.map(c => c.count);

        if (statusChartInstance) {
            statusChartInstance.destroy();
        }

        statusChartInstance = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: labels,
                datasets: [{
                    data: values,
                    backgroundColor: [
                        'rgba(16, 185, 129, 0.6)', // Active (green)
                        'rgba(6, 182, 212, 0.6)',  // Completed (blue)
                        'rgba(239, 68, 68, 0.6)'   // Cancelled (red)
                    ],
                    borderColor: [
                        '#10b981',
                        '#06b6d4',
                        '#ef4444'
                    ],
                    borderWidth: 1
                }]
            },
            options: {
                responsive: true,
                plugins: {
                    legend: {
                        position: 'right',
                        labels: { color: '#9ca3af', font: { size: 10 } }
                    }
                }
            }
        });
    }

    // Populate Bookings database view table in Admin Panel
    function fetchAdminBookingsTable() {
        fetch('/api/bookings')
            .then(res => res.json())
            .then(data => {
                const tbody = document.querySelector('#admin-bookings-table tbody');
                tbody.innerHTML = '';

                if (data.length === 0) {
                    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;">No bookings found.</td></tr>`;
                    return;
                }

                data.forEach(b => {
                    const tr = document.createElement('tr');
                    
                    let statusClass = 'text-emerald';
                    if (b.status === 'Cancelled') statusClass = 'text-red';
                    else if (b.status === 'Completed') statusClass = 'text-cyan';

                    tr.innerHTML = `
                        <td>${b.id}</td>
                        <td>${b.username}</td>
                        <td>${b.station_name}</td>
                        <td>${b.slot_time}</td>
                        <td>${b.connector_type}</td>
                        <td>${b.duration_hours}h</td>
                        <td>₹${b.estimated_cost.toFixed(2)}</td>
                        <td class="${statusClass}">${b.status}</td>
                    `;
                    tbody.appendChild(tr);
                });
            });
    }

    // Register New Station form submission AJAX
    document.getElementById('add-station-form').addEventListener('submit', function (e) {
        e.preventDefault();

        const name = document.getElementById('add-name').value;
        const address = document.getElementById('add-address').value;
        const latitude = parseFloat(document.getElementById('add-lat').value);
        const longitude = parseFloat(document.getElementById('add-lng').value);
        const rate_per_kwh = parseFloat(document.getElementById('add-rate').value);
        const operating_hours = document.getElementById('add-hours').value;
        
        // Collect checked connectors
        const checkboxes = document.querySelectorAll('input[name="add-connector"]:checked');
        const connector_types = Array.from(checkboxes).map(cb => cb.value);

        if (connector_types.length === 0) {
            showToast("Check at least one connector type", "error");
            return;
        }

        const newStation = {
            name, address, latitude, longitude, rate_per_kwh, operating_hours, connector_types
        };

        fetch('/api/admin/station/add', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(newStation)
        })
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                showToast("New station registered successfully!", "success");
                // Clear form
                document.getElementById('add-station-form').reset();
                // Refresh map
                fetchStations();
                fetchAdminStats();
            } else {
                showToast(data.message, "error");
            }
        });
    });

    // Time ticker for Status Bar
    function updateClock() {
        const timeEl = document.getElementById('status-time');
        if (!timeEl) return;
        const now = new Date();
        const hrs = now.getHours().toString().padStart(2, '0');
        const mins = now.getMinutes().toString().padStart(2, '0');
        timeEl.innerText = `${hrs}:${mins}`;
    }
    setInterval(updateClock, 60000);
    updateClock();

});
