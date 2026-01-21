
        document.addEventListener('DOMContentLoaded', function() {
            // Global variables
            let mapsIndoorsInstance;
            let mapboxInstance;
            let miDirectionsService;
            let miDirectionsRenderer;
            let roomsData = [];
            let selectedRoomId = null;
            let currentRoute = null;
            let currentLegIndex = 0;
            let routeRooms = [];
            let lastUpdatedTime = new Date();

            // Initialize MapsIndoors
            initializeMapsIndoors();

            // Initialize tab switching
            const tabs = document.querySelectorAll('.tab');
            tabs.forEach(tab => {
                tab.addEventListener('click', () => {
                    // Remove active class from all tabs and content
                    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
                    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
                    
                    // Add active class to clicked tab and corresponding content
                    tab.classList.add('active');
                    document.getElementById(`${tab.dataset.tab}-tab`).classList.add('active');
                });
            });

            // Toggle legend
            document.getElementById('toggle-legend').addEventListener('click', () => {
                document.getElementById('legend').classList.toggle('visible');
            });

            // Close info card
            document.getElementById('info-card-close').addEventListener('click', () => {
                document.getElementById('info-card').classList.remove('visible');
                selectedRoomId = null;
                updateRoomHighlights();
            });

            // Room status change buttons
            document.getElementById('start-cleaning').addEventListener('click', () => {
                if (selectedRoomId) {
                    updateRoomStatus(selectedRoomId, 'in-progress');
                    updateInfoCard(selectedRoomId);
                }
            });

            // Route navigation buttons
            document.getElementById('next-stop').addEventListener('click', () => {
                if (currentRoute && currentLegIndex < currentRoute.legs.length - 1) {
                    currentLegIndex++;
                    miDirectionsRenderer.nextLeg();
                    updateRouteUI();
                }
            });

            document.getElementById('previous-stop').addEventListener('click', () => {
                if (currentRoute && currentLegIndex > 0) {
                    currentLegIndex--;
                    miDirectionsRenderer.previousLeg();
                    updateRouteUI();
                }
            });

            document.getElementById('cancel-route').addEventListener('click', () => {
                clearRoute();
            });

            // Calculate route button
            document.getElementById('calculate-route').onclick = function() {
                calculateRoute();
            };
                
            
            // Room selection buttons
            document.getElementById('select-all-rooms').addEventListener('click', () => {
                const checkboxes = document.querySelectorAll('#room-checklist input[type="checkbox"]');
                checkboxes.forEach(checkbox => {
                    checkbox.checked = true;
                });
                populateSelectedRooms();
            });
            
            document.getElementById('select-ten-rooms').addEventListener('click', () => {
                // Clear current selection
                routeRooms = [];
                // Get 10 random rooms that need cleaning
                const shuffled = roomsData.filter(room => !room.isSpecial && room.status === 'needs-cleaning').sort(() => 0.5 - Math.random());
                const selected = shuffled.slice(0, 10);
                selected.forEach(room => {
                    routeRooms.push(room.id);
                });
                populateSelectedRooms();
            });
            
            document.getElementById('clear-selected-rooms').addEventListener('click', () => {
                const checkboxes = document.querySelectorAll('#room-checklist input[type="checkbox"]');
                checkboxes.forEach(checkbox => {
                    checkbox.checked = false;
                });
                populateSelectedRooms();
            });

            // Initialize map
            async function initializeMapsIndoors() {
                try {
                    // Initialize map
                    const mapViewOptions = {
                        accessToken: 'pk.eyJ1IjoiZ2V3YS1tYXBzcGVvcGxlIiwiYSI6ImNsZzJudDB4ZTAwcnEzZnAwb2VvbTYwYnIifQ.w-cnsU-xP9jaly_qrgy_iA',
                        element: document.getElementById('map'),
                        center: { lat: 30.3603212, lng: -97.7422623 }, // Austin Office
                        zoom: 20,
                        maxZoom: 22,
                    };

                    mapsindoors.MapsIndoors.setMapsIndoorsApiKey('02c329e6777d431a88480a09');

                    const mapViewInstance = new mapsindoors.mapView.MapboxV3View(mapViewOptions);
                    mapsIndoorsInstance = new mapsindoors.MapsIndoors({
                        mapView: mapViewInstance,
                    });
                    mapboxInstance = mapViewInstance.getMap();

                    // Initialize directions services
                    miDirectionsService = new mapsindoors.services.DirectionsService();
                    miDirectionsRenderer = new mapsindoors.directions.DirectionsRenderer({
                        mapsIndoors: mapsIndoorsInstance,
                        fitBounds: true,
                        fitBoundsPadding: 200,
                        strokeColor: '#4caf50',
                        strokeWeight: 4,
                        strokeOpacity: 0.8
                    });

                    // Add floor selector
                    const floorSelectorElement = document.createElement('div');
                    new mapsindoors.FloorSelector(floorSelectorElement, mapsIndoorsInstance);
                    mapboxInstance.addControl({ 
                        onAdd: function () { return floorSelectorElement; },
                        onRemove: function () { }
                    });

                    // Wait for MapsIndoors to be ready
                    mapsIndoorsInstance.addListener('ready', async () => {
                        console.log('MapsIndoors is ready');
                        await loadRooms();
                        setupEventListeners();
           
                    });

                    // Handle errors
                    mapsIndoorsInstance.addListener('error', (error) => {
                        console.error('MapsIndoors error:', error);
                    });
                } catch (error) {
                    console.error('Error initializing MapsIndoors:', error);
                }
            }

            // Load room data
            async function loadRooms() {
                try {
                    // Get locations with room types
                    const locations = await mapsindoors.services.LocationsService.getLocations({
                        types: ['MeetingRoom', 'MeetingRoom Small', 'MeetingRoom Extra Small', 'MeetingRoom Medium', 'MeetingRoom Large'],
                        venue: 'AUSTINOFFICE',
                        take: 100
                    });
                    
                    console.log(`Found ${locations.length} rooms`);
                    
                    // If no meeting rooms, get other room-like locations
                    if (locations.length === 0) {
                        const additionalLocations = await mapsindoors.services.LocationsService.getLocations({
                            venue: 'AUSTINOFFICE',
                            take: 100
                        });
                        
                        const roomCandidates = additionalLocations.filter(location => {
                            return location.geometry && 
                                (location.geometry.type === "Polygon" || 
                                location.geometry.type === "MultiPolygon");
                        }).slice(0, 10);
                        
                        locations.push(...roomCandidates);
                    }
                    
                    // Convert to our room data format
                    roomsData = [];
                    
                    // Process locations for regular rooms
                    for (let i = 0; i < locations.length; i++) {
                        const location = locations[i];
                        // Assign 40% of rooms as needs-cleaning
                        const needsCleaning = i % 10 < 4;
                        const status = needsCleaning ? 'needs-cleaning' : 'clean';
                        
                        roomsData.push({
                            id: location.id,
                            name: location.properties.name || `Room ${location.id.substring(0, 5)}`,
                            floor: location.properties.floor,
                            location: {
                                lat: location.properties.anchor.coordinates[1], // latitude is second element
                                lng: location.properties.anchor.coordinates[0]  // longitude is first element
                            },
                            status: status,
                            lastCleaned: status === 'clean' ? generateRandomTime() : null
                        });
                    }
                    
                    // Create the cleaning start/end points
                    if (locations.length > 0) {
                        const firstRoom = locations[0];
                        const firstCoords = firstRoom.properties.anchor.coordinates;
                        const floor = firstRoom.properties.floor;
                        
                        // Add cleaning start point
                        roomsData.push({
                            id: 'cleaning-start',
                            name: 'Cleaning Start',
                            floor: floor,
                            location: {
                                lat: firstCoords[1] - 0.0002,
                                lng: firstCoords[0] - 0.0002
                            },
                            status: 'clean',
                            isSpecial: true,
                            lastCleaned: new Date()
                        });
                        
                        // Add cleaning end point
                        roomsData.push({
                            id: 'cleaning-end',
                            name: 'Cleaning End',
                            floor: floor,
                            location: {
                                lat: firstCoords[1] + 0.0002,
                                lng: firstCoords[0] + 0.0002
                            },
                            status: 'clean',
                            isSpecial: true,
                            lastCleaned: new Date()
                        });
                        
                        // Add markers for start/end on the map
                        new mapboxgl.Marker({ color: '#f44336' })
                            .setLngLat([-97.74217691951156, 30.360261587961517])
                            .addTo(mapboxInstance);
                            
                        new mapboxgl.Marker({ color: '#4CAF50' })
                            .setLngLat([-97.74226385130297, 30.360297515160852])
                            .addTo(mapboxInstance);
                    }
                    
                    // Update display rules
                    updateRoomDisplayRules();
                    
                    // Populate UI
                    renderRoomList();
                    populateRoomDropdowns();
                    populateSelectedRooms();
                    
                    // Get most populated floor
                    const floorCounts = {};
                    roomsData.forEach(room => {
                        floorCounts[room.floor] = (floorCounts[room.floor] || 0) + 1;
                    });
                    
                    const mostPopulatedFloor = Object.entries(floorCounts)
                        .sort((a, b) => b[1] - a[1])[0][0];
                    
                    // Set initial floor
                    mapsIndoorsInstance.setFloor(parseInt(mostPopulatedFloor));
                    
                    // Center map on rooms
                    recenterMap();
                } catch (error) {
                    console.error('Error loading room data:', error);
                }
            }

            function updateRoomDisplayRules() {
                // Group rooms by status
                const cleanRooms = roomsData.filter(room => room.status === 'clean').map(room => room.id);
                const needsCleaningRooms = roomsData.filter(room => room.status === 'needs-cleaning').map(room => room.id);
                const inProgressRooms = roomsData.filter(room => room.status === 'in-progress').map(room => room.id);

                // Apply display rules based on status
                mapsIndoorsInstance.setDisplayRule(cleanRooms, {
                    polygonVisible: true,
                    polygonFillColor: '#4CAF50', // Clean color
                    extrusionFillColor: '#4CAF50',
                    polygonFillOpacity: 0.3,
                    polygonStrokeColor: '#4CAF50',
                    polygonStrokeOpacity: 0.8,
                    polygonStrokeWidth: 1,
                    zoomFrom: 16
                });

                mapsIndoorsInstance.setDisplayRule(needsCleaningRooms, {
                    polygonVisible: true,
                    polygonFillColor: '#f44336', // Needs cleaning color
                    extrusionFillColor: '#f44336',
                    polygonFillOpacity: 0.3,
                    polygonStrokeColor: '#f44336',
                    polygonStrokeOpacity: 0.8,
                    polygonStrokeWidth: 1,
                    zoomFrom: 16
                });

                mapsIndoorsInstance.setDisplayRule(inProgressRooms, {
                    polygonVisible: true,
                    polygonFillColor: '#ff9800', // In progress color
                    extrusionFillColor: '#ff9800',
                    polygonFillOpacity: 0.3,
                    polygonStrokeColor: '#ff9800',
                    polygonStrokeOpacity: 0.8,
                    polygonStrokeWidth: 1,
                    zoomFrom: 16
                });
            }

            function renderRoomList() {
                const roomList = document.getElementById('room-list');
                roomList.innerHTML = '';

                if (roomsData.length === 0) {
                    roomList.innerHTML = `
                        <div style="padding: 20px; text-align: center; color: var(--text-light);">
                            <i class="fas fa-info-circle" style="font-size: 24px; margin-bottom: 10px;"></i>
                            <p>No rooms available.</p>
                        </div>
                    `;
                    return;
                }

                // Sort rooms: needs cleaning first, then in progress, then clean
                const sortedRooms = [...roomsData].sort((a, b) => {
                    const statusPriority = {
                        'needs-cleaning': 0,
                        'in-progress': 1,
                        'clean': 2
                    };
                    return statusPriority[a.status] - statusPriority[b.status];
                });

                sortedRooms.forEach(room => {
                    const roomCard = document.createElement('div');
                    roomCard.className = `room-card ${room.status} ${selectedRoomId === room.id ? 'selected' : ''}`;
                    roomCard.dataset.id = room.id;

                    let statusText = 'Clean';
                    let statusIcon = 'fas fa-check-circle';
                    if (room.status === 'needs-cleaning') {
                        statusText = 'Needs Cleaning';
                        statusIcon = 'fas fa-exclamation-triangle';
                    } else if (room.status === 'in-progress') {
                        statusText = 'Cleaning in Progress';
                        statusIcon = 'fas fa-broom';
                    }

                    roomCard.innerHTML = `
                        <div class="room-header">
                            <div class="room-name">${room.name}</div>
                            <div class="room-status ${room.status}">
                                <i class="${statusIcon}"></i>
                                <span>${statusText}</span>
                            </div>
                        </div>
                        <div class="room-details">
                            <div>Floor ${room.floor/10}</div>
                            ${room.lastCleaned ? `<div>Last cleaned: ${formatTime(room.lastCleaned)}</div>` : ''}
                        </div>
                    `;

                    roomCard.addEventListener('click', () => {
                        selectRoom(room.id, true);
                        mapsIndoorsInstance.selectLocation(room);
                    });

                    roomList.appendChild(roomCard);
                });
            }

            function populateRoomDropdowns() {
                const startPoint = document.getElementById('start-point');
                const endPoint = document.getElementById('end-point');
                const addRoom = document.getElementById('add-room');

                // Only proceed if we have rooms data
                if (!roomsData || roomsData.length === 0) {
                    console.warn('No rooms data available to populate dropdowns');
                    return;
                }

                // Clear and populate start point dropdown if it exists
                if (startPoint) {
                    startPoint.innerHTML = '<option value="">Select starting point...</option>';
                    roomsData.forEach(room => {
                        if (!room.isSpecial) { // Skip special rooms (cleaning start/end)
                            const option = document.createElement('option');
                            option.value = room.id;
                            option.textContent = `${room.name} (Floor ${room.floor})`;
                            startPoint.appendChild(option);
                        }
                    });
                }

                // Clear and populate end point dropdown if it exists
                if (endPoint) {
                    endPoint.innerHTML = '<option value="">Select end point...</option>';
                    roomsData.forEach(room => {
                        if (!room.isSpecial) { // Skip special rooms (cleaning start/end)
                            const option = document.createElement('option');
                            option.value = room.id;
                            option.textContent = `${room.name} (Floor ${room.floor})`;
                            endPoint.appendChild(option);
                        }
                    });
                }

                // Clear and populate add room dropdown if it exists
                if (addRoom) {
                    addRoom.innerHTML = '<option value="">Add a room to clean...</option>';
                    roomsData.forEach(room => {
                        if (!room.isSpecial && room.status === 'needs-cleaning') {
                            const option = document.createElement('option');
                            option.value = room.id;
                            option.textContent = `${room.name} (Floor ${room.floor})`;
                            addRoom.appendChild(option);
                        }
                    });
                }
            }

            function populateSelectedRooms() {

                const roomChecklist = document.getElementById('room-checklist');
                if (!roomChecklist) {
                    console.warn('Room checklist element not found');
                    return;
                }

                // Clear existing content
                roomChecklist.innerHTML = '';

                // Only show rooms that need cleaning
                const roomsNeedingCleaning = roomsData.filter(room => 
                    !room.isSpecial && room.status === 'needs-cleaning'
                );

                if (roomsNeedingCleaning.length === 0) {
                    roomChecklist.innerHTML = `
                        <div style="text-align: center; padding: 20px; color: var(--text-light);">
                            <i class="fas fa-check-circle" style="font-size: 24px; margin-bottom: 10px;"></i>
                            <p>No rooms need cleaning!</p>
                        </div>
                    `;
                    return;
                }

                // Add selection buttons with improved styling
                const buttonContainer = document.createElement('div');
                buttonContainer.style.display = 'flex';
                buttonContainer.style.gap = '10px';
                buttonContainer.style.padding = '10px';
                buttonContainer.style.backgroundColor = 'var(--bg-color)';
                buttonContainer.style.borderRadius = '8px';
                buttonContainer.style.marginBottom = '15px';

                buttonContainer.innerHTML = `
                    <button class="btn btn-secondary" id="select-all-rooms" style="flex: 1; padding: 10px; border-radius: 6px; display: flex; align-items: center; justify-content: center; gap: 8px;">
                        <i class="fas fa-check-square"></i>
                        <span>Select All</span>
                    </button>
                    <button class="btn btn-secondary" id="select-ten-rooms" style="flex: 1; padding: 10px; border-radius: 6px; display: flex; align-items: center; justify-content: center; gap: 8px;">
                        <i class="fas fa-random"></i>
                        <span>Select 10</span>
                    </button>
                    <button class="btn btn-secondary" id="clear-selected-rooms" style="flex: 1; padding: 10px; border-radius: 6px; display: flex; align-items: center; justify-content: center; gap: 8px;">
                        <i class="fas fa-square"></i>
                        <span>Clear All</span>
                    </button>
                `;

                roomChecklist.appendChild(buttonContainer);

                // Add event listeners for buttons
                document.getElementById('select-all-rooms').addEventListener('click', () => {
                    roomsNeedingCleaning.forEach(room => {
                        if (!routeRooms.includes(room.id)) {
                            routeRooms.push(room.id);
                        }
                    });
                    populateSelectedRooms();
                });

                document.getElementById('select-ten-rooms').addEventListener('click', () => {
                    // Clear current selection
                    routeRooms = [];
                    // Get 10 random rooms that need cleaning
                    const shuffled = roomsNeedingCleaning.sort(() => 0.5 - Math.random());
                    const selected = shuffled.slice(0, 10);
                    selected.forEach(room => {
                        routeRooms.push(room.id);
                    });
                    populateSelectedRooms();
                });

                document.getElementById('clear-selected-rooms').addEventListener('click', () => {
                    routeRooms = [];
                    populateSelectedRooms();
                });

                // Create checklist items with a container
                const checklistContainer = document.createElement('div');
                checklistContainer.style.maxHeight = '400px';
                checklistContainer.style.overflowY = 'auto';
                checklistContainer.style.borderRadius = '8px';
                checklistContainer.style.border = '1px solid var(--border-color)';

                roomsNeedingCleaning.forEach(room => {
                    const checklistItem = document.createElement('div');
                    checklistItem.className = 'room-checklist-item';
                    checklistItem.style.display = 'flex';
                    checklistItem.style.alignItems = 'center';
                    checklistItem.style.padding = '12px';
                    checklistItem.style.borderBottom = '1px solid var(--border-color)';
                    checklistItem.style.backgroundColor = 'white';

                    const checkbox = document.createElement('input');
                    checkbox.type = 'checkbox';
                    checkbox.id = `room-${room.id}`;
                    checkbox.value = room.id;
                    checkbox.style.marginRight = '12px';
                    checkbox.style.width = '18px';
                    checkbox.style.height = '18px';

                    // Check if room is already in route
                    checkbox.checked = routeRooms.includes(room.id);

                    const label = document.createElement('label');
                    label.htmlFor = `room-${room.id}`;
                    label.style.flex = '1';
                    label.style.cursor = 'pointer';
                    label.innerHTML = `
                        <div style="font-weight: 500; font-size: 1rem;">${room.name}</div>
                        <div style="font-size: 0.85rem; color: var(--text-light);">
                            Floor ${room.floor/10}
                        </div>
                    `;

                    // Add change event listener
                    checkbox.addEventListener('change', () => {
                        if (checkbox.checked) {
                            if (!routeRooms.includes(room.id)) {
                                routeRooms.push(room.id);
                            }
                        } else {
                            routeRooms = routeRooms.filter(id => id !== room.id);
                        }
                        updateRouteRoomsList();
                    });

                    checklistItem.appendChild(checkbox);
                    checklistItem.appendChild(label);
                    checklistContainer.appendChild(checklistItem);
                });

                roomChecklist.appendChild(checklistContainer);
            }

            function updateRouteRoomsList() {
                const container = document.getElementById('selected-rooms-container');
                if (!container) {
                    console.warn('Selected rooms container not found');
                    return;
                }

                // Clear existing content
                container.innerHTML = '';

                if (routeRooms.length === 0) {
                    container.innerHTML = `
                        <div style="text-align: center; padding: 10px; color: var(--text-light);">
                            No rooms selected for cleaning
                        </div>
                    `;
                    return;
                }

                // Create room tags
                routeRooms.forEach(roomId => {
                    const room = roomsData.find(r => r.id === roomId);
                    if (!room) return;

                    const roomTag = document.createElement('div');
                    roomTag.className = 'room-tag';
                    roomTag.style.display = 'inline-flex';
                    roomTag.style.alignItems = 'center';
                    roomTag.style.backgroundColor = 'var(--primary-light)';
                    roomTag.style.borderRadius = '16px';
                    roomTag.style.padding = '5px 10px';
                    roomTag.style.margin = '0 5px 5px 0';
                    roomTag.style.fontSize = '0.8rem';
                    roomTag.style.gap = '5px';

                    roomTag.innerHTML = `
                        <span>${room.name}</span>
                        <span class="room-tag-remove" data-id="${room.id}">×</span>
                    `;

                    // Add click event to remove room
                    roomTag.querySelector('.room-tag-remove').addEventListener('click', () => {
                        routeRooms = routeRooms.filter(id => id !== room.id);
                        updateRouteRoomsList();
                        // Update checkbox state
                        const checkbox = document.getElementById(`room-${room.id}`);
                        if (checkbox) {
                            checkbox.checked = false;
                        }
                    });

                    container.appendChild(roomTag);
                });
            }

            function setupEventListeners() {
                // MapsIndoors click event
                mapsIndoorsInstance.addListener('click', (event) => {
                    if (event && event.id) {
                        const roomId = event.id;
                        if (roomsData.some(room => room.id === roomId)) {
                            selectRoom(roomId);
                            
                        }
                    }
                });
            }

            function selectRoom(roomId, shouldFlyTo = false) {
                selectedRoomId = roomId;
                const room = roomsData.find(room => room.id === roomId);
                if (!room) return;

                // Update room selection in UI
                document.querySelectorAll('.room-card').forEach(card => {
                    if (card.dataset.id === roomId) {
                        card.classList.add('selected');
                    } else {
                        card.classList.remove('selected');
                    }
                });

                // Update info card
                updateInfoCard(roomId);

                // Only move camera if explicitly requested
                if (shouldFlyTo) {
                    mapboxInstance.flyTo({
                        center: [room.location.lng, room.location.lat],
                        zoom: 21,
                        duration: 1000
                    });
                    
                    // Set floor
                    mapsIndoorsInstance.setFloor(parseInt(room.floor));
                }

                mapsIndoorsInstance.selectLocation(room);
            }

            function updateInfoCard(roomId) {
                const room = roomsData.find(room => room.id === roomId);
                if (!room) return;

                const infoCard = document.getElementById('info-card');
                const title = document.getElementById('info-card-title');
                const status = document.getElementById('info-card-status');
                const location = document.getElementById('info-card-location');
                const lastCleaned = document.getElementById('info-card-last-cleaned');
                const actions = document.getElementById('info-card-actions');

                // Update info card content
                title.textContent = room.name;
                
                let statusText = 'Clean';
                let statusIcon = 'fas fa-check-circle';
                let statusClass = 'clean';
                
                if (room.status === 'needs-cleaning') {
                    statusText = 'Needs Cleaning';
                    statusIcon = 'fas fa-exclamation-triangle';
                    statusClass = 'needs-cleaning';
                } else if (room.status === 'in-progress') {
                    statusText = 'Cleaning in Progress';
                    statusIcon = 'fas fa-broom';
                    statusClass = 'in-progress';
                }
                
                status.innerHTML = `<i class="${statusIcon}"></i><span>${statusText}</span>`;
                status.className = `info-card-status ${statusClass}`;
                
                location.textContent = `Floor ${room.floor}`;
                lastCleaned.textContent = room.lastCleaned ? `Last cleaned: ${formatTime(room.lastCleaned)}` : 'Not recently cleaned';

                // Update action buttons based on status
                if (room.status === 'clean') {
                    actions.innerHTML = `
                        <button class="btn btn-secondary" id="mark-needs-cleaning">
                            <i class="fas fa-exclamation-triangle"></i>
                            Mark as Needs Cleaning
                        </button>
                    `;
                    document.getElementById('mark-needs-cleaning').addEventListener('click', () => {
                        updateRoomStatus(roomId, 'needs-cleaning');
                        updateInfoCard(roomId);
                    });
                } else if (room.status === 'needs-cleaning') {
                    actions.innerHTML = `
                        <button class="btn btn-primary" id="start-cleaning">
                            <i class="fas fa-broom"></i>
                            Start Cleaning
                        </button>
                    `;
                    document.getElementById('start-cleaning').addEventListener('click', () => {
                        updateRoomStatus(roomId, 'in-progress');
                        updateInfoCard(roomId);
                    });
                } else if (room.status === 'in-progress') {
                    actions.innerHTML = `
                        <button class="btn btn-primary" id="mark-clean">
                            <i class="fas fa-check-circle"></i>
                            Mark as Clean
                        </button>
                    `;
                    document.getElementById('mark-clean').addEventListener('click', () => {
                        updateRoomStatus(roomId, 'clean');
                        updateInfoCard(roomId);
                    });
                }

                // Show info card
                infoCard.classList.add('visible');
            }

            function updateRoomStatus(roomId, newStatus) {
                const roomIndex = roomsData.findIndex(room => room.id === roomId);
                if (roomIndex === -1) return;

                // Update room status
                roomsData[roomIndex].status = newStatus;
                
                // Update last cleaned time if marked as clean
                if (newStatus === 'clean') {
                    roomsData[roomIndex].lastCleaned = new Date();
                }

                // Update display rules
                updateRoomDisplayRules();
                
                // Update room list
                renderRoomList();
                
                // Update dropdowns (for route planning)
                populateRoomDropdowns();
                
                // Update info card immediately
                updateInfoCard(roomId);
                
                // Update route rooms list if this room is in the route
                if (routeRooms.includes(roomId)) {
                    updateRouteRoomsList();
                }
            }

            function addRoomToRoute(roomId) {
                if (routeRooms.includes(roomId)) return;
                
                routeRooms.push(roomId);
                updateRouteRoomsList();
            }

            function removeRoomFromRoute(roomId) {
                routeRooms = routeRooms.filter(id => id !== roomId);
                updateRouteRoomsList();
            }

            async function calculateRoute() {
                // Use the provided location IDs for start and end points
                const startLocationId = 'a45cec871c3e4444a09814ca';
                const endLocationId = 'a45cec871c3e4444a09814ca';
                
                // Get selected rooms from checklist
                populateSelectedRooms();
                
                if (routeRooms.length === 0) {
                    alert('Please select at least one room to clean.');
                    return;
                }
                
                try {
                    // Get locations data using the IDs
                    const startLocation = await mapsindoors.services.LocationsService.getLocation(startLocationId);
                    const endLocation = await mapsindoors.services.LocationsService.getLocation(endLocationId);
                    
                    if (!startLocation || !endLocation) {
                        console.error('Start or end location not found:', { startLocation, endLocation });
                        alert('Start or end point not found.');
                        return;
                    }

                    // Filter waypoints (rooms that need cleaning)
                    const waypoints = [];
                    for (let i = 0; i < routeRooms.length; i++) {
                        const room = roomsData.find(r => r.id === routeRooms[i]);
                        if (room && room.id !== startLocationId && room.id !== endLocationId) {
                            waypoints.push({
                                lat: room.location.lat,
                                lng: room.location.lng,
                                floor: parseInt(room.floor)
                            });
                        }
                    }

                    if (waypoints.length === 0) {
                        console.error('No valid waypoints found');
                        alert('No valid waypoints found for the route.');
                        return;
                    }
                    
                    // Construct route request using the location data
                    const routeRequest = {
                        origin: {
                            lat: startLocation.properties.anchor.coordinates[1],
                            lng: startLocation.properties.anchor.coordinates[0],
                            floor: parseInt(startLocation.properties.floor)
                        },
                        destination: {
                            lat: endLocation.properties.anchor.coordinates[1],
                            lng: endLocation.properties.anchor.coordinates[0],
                            floor: parseInt(endLocation.properties.floor)
                        },
                        stops: waypoints,
                        optimize: true
                    };
                    
                    console.log('Route request:', JSON.stringify(routeRequest, null, 2));
                    
                    // Verify MapsIndoors service is initialized
                    if (!miDirectionsService) {
                        console.error('MapsIndoors Directions Service not initialized');
                        alert('Routing service not available. Please refresh the page.');
                        return;
                    }

                    // Calculate route
                    const routeResult = await miDirectionsService.getRoute(routeRequest);
                    
                    if (!routeResult) {
                        console.error('No route result returned');
                        alert('Could not calculate a route. No result returned.');
                        return;
                    }

                    // Add detailed logging
                    console.log('Full route result:', JSON.stringify(routeResult, null, 2));
                    console.log('Route legs:', routeResult.legs);
                    if (routeResult.legs && routeResult.legs.length > 0) {
                        console.log('First leg example:', routeResult.legs[0]);
                    }
                    
                    // Set current route
                    currentRoute = routeResult;
                    currentLegIndex = 0;
                    
                    // Show route on map
                    miDirectionsRenderer.setRoute(routeResult);
                    
                    // Switch to first floor in route
                    if (routeResult.legs[0] && routeResult.legs[0].start_location) {
                        mapsIndoorsInstance.setFloor(routeResult.legs[0].start_location.zLevel);
                    }
                    
                    // Show route menu
                    document.getElementById('route-menu').classList.add('visible');
                    
                    // Update UI
                    updateRouteUI();
                    
                    // Switch to map view on mobile
                    if (window.innerWidth <= 768) {
                        document.getElementById('sidebar').classList.remove('collapsed');
                    }
                } catch (error) {
                    console.error('Error calculating route:', error);
                    console.error('Error details:', {
                        message: error.message,
                        stack: error.stack,
                        name: error.name
                    });
                    alert('Error calculating route. Please check the console for details.');
                }
            }

            function updateRouteUI() {
                if (!currentRoute || !currentRoute.legs || currentRoute.legs.length === 0) {
                    return;
                }
                
                const nextButton = document.getElementById('next-stop');
                const prevButton = document.getElementById('previous-stop');
                const progressIndicator = document.getElementById('progress-indicator');
                
                // Enable/disable buttons based on current position
                prevButton.disabled = currentLegIndex <= 0;
                nextButton.disabled = currentLegIndex >= currentRoute.legs.length - 1;
                
                // Update progress indicator
                progressIndicator.textContent = `Stop ${currentLegIndex + 1} of ${currentRoute.legs.length}`;
                
                // Get current leg
                const currentLeg = currentRoute.legs[currentLegIndex];
                if (!currentLeg) return;

                // Set floor
                if (currentLeg.start_location) {
                    mapsIndoorsInstance.setFloor(currentLeg.start_location.zLevel);
                }

                // Debug logging
                console.log('Current leg:', currentLeg);
                console.log('leg_end_reason:', currentLeg.leg_end_reason);
                console.log('Current leg index:', currentLegIndex);

                // Handle different leg types based on metadata
                if (currentLegIndex === currentRoute.legs.length - 1) {
                    // At the end point
                    document.getElementById('info-card').classList.remove('visible');
                    const routeRoomName = document.getElementById('route-room-name');
                    const routeRoomStatus = document.getElementById('route-room-status');
                    routeRoomName.textContent = 'Cleaning End';
                    routeRoomStatus.innerHTML = `
                        <i class="fas fa-flag-checkered" style="color: var(--clean-color);"></i>
                        <span>Route Complete</span>
                    `;
                } else if (currentLeg.leg_end_reason === 'floor_change') {
                    // We're changing floors, show navigation state
                    showNavigatingState('Changing Floors...');
                } else if (currentLeg.leg_end_reason === 'stop_reached') {
                    // At a room that needs cleaning
                    const stopIndex = currentLeg.stop_index;
                    const roomId = routeRooms[stopIndex];
                    const room = roomsData.find(r => r.id === roomId);
                    
                    if (room) {
                        updateRouteRoomInfo(room);
                        selectRoom(room.id, false);
                    } else {
                        showNavigatingState();
                    }
                } else {
                    // We're at an intermediate navigation point
                    showNavigatingState();
                }
            }
            
            function showNavigatingState(message = 'Following route to next room') {
                document.getElementById('info-card').classList.remove('visible');
                const routeRoomName = document.getElementById('route-room-name');
                const routeRoomStatus = document.getElementById('route-room-status');
                routeRoomName.textContent = 'Navigating...';
                routeRoomStatus.innerHTML = `
                    <i class="fas fa-walking" style="color: var(--primary-color);"></i>
                    <span>${message}</span>
                `;
            }

            function updateRouteRoomInfo(room) {
                if (!room) return;
                
                const roomName = document.getElementById('route-room-name');
                const roomStatus = document.getElementById('route-room-status');
                
                // Update room info
                roomName.textContent = room.name;
                
                // Update status indicator
                let statusText = 'Clean';
                let statusIcon = 'fas fa-check-circle';
                let statusColor = 'var(--clean-color)';
                
                if (room.status === 'needs-cleaning') {
                    statusText = 'Needs Cleaning';
                    statusIcon = 'fas fa-exclamation-triangle';
                    statusColor = 'var(--needs-cleaning-color)';
                } else if (room.status === 'in-progress') {
                    statusText = 'Cleaning in Progress';
                    statusIcon = 'fas fa-broom';
                    statusColor = 'var(--in-progress-color)';
                }
                
                roomStatus.innerHTML = `
                    <i class="${statusIcon}" style="color: ${statusColor};"></i>
                    <span>${statusText}</span>
                `;

                // Show info card for rooms that need attention
                if (room.status === 'needs-cleaning' || room.status === 'in-progress') {
                    selectRoom(room.id, false); // Don't move camera
                }
            }

            function clearRoute() {
                if (miDirectionsRenderer) {
                    miDirectionsRenderer.setRoute(null);
                }
                
                currentRoute = null;
                currentLegIndex = 0;
                
                // Hide route menu
                document.getElementById('route-menu').classList.remove('visible');
            }

            function recenterMap() {
                if (roomsData.length === 0) return;
                
                // Create bounds object
                const bounds = new mapboxgl.LngLatBounds();
                
                // Add all room locations to bounds
                roomsData.forEach(room => {
                    bounds.extend([room.location.lng, room.location.lat]);
                });
                
                // Fit map to bounds
                mapboxInstance.fitBounds(bounds, {
                    padding: 100,
                    duration: 1000
                });
            }

            // Helper functions
            function formatTime(date) {
                if (!(date instanceof Date)) {
                    date = new Date(date);
                }
                
                const now = new Date();
                const diffMs = now - date;
                const diffMins = Math.floor(diffMs / 60000);
                const diffHours = Math.floor(diffMs / 3600000);
                const diffDays = Math.floor(diffMs / 86400000);
                
                if (diffMins < 60) {
                    return `${diffMins} minute${diffMins !== 1 ? 's' : ''} ago`;
                } else if (diffHours < 24) {
                    return `${diffHours} hour${diffHours !== 1 ? 's' : ''} ago`;
                } else if (diffDays < 7) {
                    return `${diffDays} day${diffDays !== 1 ? 's' : ''} ago`;
                } else {
                    return date.toLocaleString();
                }
            }

            function generateRandomTime() {
                const now = new Date();
                // Random time between 1 minute and 48 hours ago
                const randomMinutesAgo = Math.floor(Math.random() * (48 * 60)) + 1;
                return new Date(now - randomMinutesAgo * 60000);
            }
        });
    