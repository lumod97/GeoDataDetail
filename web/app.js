let map;
let routeLayer;
let markers = [];
const selectedLocations = new Map();

function tryParseCoordinate(value) {
  const parts = value.split(",").map((part) => Number(part.trim()));
  if (
    parts.length === 2 &&
    Number.isFinite(parts[0]) &&
    Number.isFinite(parts[1]) &&
    parts[0] >= -180 &&
    parts[0] <= 180 &&
    parts[1] >= -90 &&
    parts[1] <= 90
  ) {
    return { longitude: parts[0], latitude: parts[1] };
  }
  return null;
}

function geocodeAddress(address) {
  const coordinate = tryParseCoordinate(address);
  if (coordinate) return Promise.resolve(coordinate);

  return new Promise((resolve, reject) => {
    new google.maps.Geocoder().geocode(
      {
        address: `${address}, Perú`,
        componentRestrictions: { country: "PE" },
        language: "es",
      },
      (results, status) => {
        if (status !== "OK" || !results.length) {
          reject(new Error(`No se encontró la dirección: "${address}" (${status})`));
          return;
        }

        const location = results[0].geometry.location;
        resolve({
          longitude: location.lng(),
          latitude: location.lat(),
          displayName: results[0].formatted_address,
        });
      }
    );
  });
}

function decodePolyline(encoded, precision = 5) {
  const factor = 10 ** precision;
  const coordinates = [];
  let index = 0;
  let latitude = 0;
  let longitude = 0;

  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    do {
      const byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
      if (byte < 0x20) break;
    } while (true);
    latitude += result & 1 ? ~(result >> 1) : result >> 1;

    result = 0;
    shift = 0;
    do {
      const byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
      if (byte < 0x20) break;
    } while (true);
    longitude += result & 1 ? ~(result >> 1) : result >> 1;

    coordinates.push({ lat: latitude / factor, lng: longitude / factor });
  }

  return coordinates;
}

function setupAutocomplete(inputId) {
  const input = document.getElementById(inputId);
  const autocomplete = new google.maps.places.Autocomplete(input, {
    componentRestrictions: { country: ["pe", "ec"] },
    fields: ["geometry", "formatted_address", "name"],
  });
  autocomplete.addListener("place_changed", () => {
    const place = autocomplete.getPlace();
    if (!place.geometry?.location) return;
    selectedLocations.set(inputId, {
      longitude: place.geometry.location.lng(),
      latitude: place.geometry.location.lat(),
      displayName: place.formatted_address || place.name,
    });
  });
}

async function calculateRoute() {
  const status = document.getElementById("status");
  const button = document.getElementById("calculate");
  const originAddress = document.getElementById("origin").value.trim();
  const destinationAddress = document.getElementById("destination").value.trim();

  try {
    if (!originAddress || !destinationAddress) {
      throw new Error("Ingresa una dirección de origen y una de destino.");
    }

    button.disabled = true;
    status.textContent = "Buscando direcciones...";

    const origin = selectedLocations.get("origin") || (await geocodeAddress(originAddress));
    const destination =
      selectedLocations.get("destination") || (await geocodeAddress(destinationAddress));

    status.textContent = "Calculando ruta...";
    const url =
      "https://router.project-osrm.org/route/v1/driving/" +
      `${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}` +
      "?overview=full&geometries=polyline";

    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`OSRM respondió con estado ${response.status}`);
    }

    const data = await response.json();
    if (data.code !== "Ok" || !data.routes?.length) {
      throw new Error(data.message || "No se encontró una ruta.");
    }

    const route = data.routes[0];
    const coordinates = decodePolyline(route.geometry);

    if (routeLayer) routeLayer.setMap(null);
    markers.forEach((marker) => marker.setMap(null));
    markers = [];

    routeLayer = new google.maps.Polyline({
      path: coordinates,
      geodesic: true,
      strokeColor: "#2563eb",
      strokeOpacity: 0.95,
      strokeWeight: 5,
      map,
    });

    markers = [
      new google.maps.Marker({
        position: { lat: origin.latitude, lng: origin.longitude },
        map,
        title: "Origen",
      }),
      new google.maps.Marker({
        position: { lat: destination.latitude, lng: destination.longitude },
        map,
        title: "Destino",
      }),
    ];

    const bounds = new google.maps.LatLngBounds();
    coordinates.forEach((point) => bounds.extend(point));
    map.fitBounds(bounds);

    const distanceKm = route.distance / 1000;
    const durationMin = route.duration / 60;
    status.textContent =
      `${origin.displayName || originAddress} → ${destination.displayName || destinationAddress}\n` +
      `Distancia: ${distanceKm.toFixed(2)} km · ` +
      `Tiempo aproximado: ${durationMin.toFixed(0)} min`;
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function initApp() {
  map = new google.maps.Map(document.getElementById("map"), {
    center: { lat: -4.4, lng: -80.55 },
    zoom: 7,
    mapTypeControl: false,
  });

  setupAutocomplete("origin");
  setupAutocomplete("destination");
  document.getElementById("route-form").addEventListener("submit", (event) => {
    event.preventDefault();
    calculateRoute();
  });
  document.getElementById("origin").addEventListener("input", () => {
    selectedLocations.delete("origin");
  });
  document.getElementById("destination").addEventListener("input", () => {
    selectedLocations.delete("destination");
  });
}
