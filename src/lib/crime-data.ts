// Crimes against women, from the National Crime Records Bureau report "Crime in India 2023",
// tables 3A.1 (states) and 3B.1 (cities above 2 million people).
// https://www.ncrb.gov.in/uploads/files/1CrimeinIndia2023PartI1.pdf
// Each row: cases in 2022, cases in 2023, and 2023 cases per 100,000 women.

type Row = [cases2022: number, cases2023: number, rate2023: number];

const CITIES: Record<string, Row> = {
  "Ahmedabad, Gujarat": [1452, 1360, 45.3],
  "Bengaluru, Karnataka": [3924, 4870, 120.0],
  "Chennai, Tamil Nadu": [736, 745, 17.3],
  "Coimbatore, Tamil Nadu": [138, 244, 22.7],
  "Delhi, Delhi": [14158, 13366, 176.4],
  "Ghaziabad, Uttar Pradesh": [1063, 904, 82.1],
  "Hyderabad, Telangana": [3145, 3822, 101.5],
  "Indore, Madhya Pradesh": [1809, 1919, 184.9],
  "Jaipur, Rajasthan": [3479, 3872, 266.3],
  "Kanpur, Uttar Pradesh": [2099, 2071, 155.1],
  "Kochi, Kerala": [754, 783, 72.8],
  "Kolkata, West Bengal": [1890, 1746, 25.7],
  "Kozhikode, Kerala": [759, 627, 58.9],
  "Lucknow, Uttar Pradesh": [2231, 2902, 209.9],
  "Mumbai, Maharashtra": [6176, 6025, 70.7],
  "Nagpur, Maharashtra": [1259, 1556, 127.3],
  "Patna, Bihar": [812, 1162, 121.2],
  "Pune, Maharashtra": [2074, 2550, 106.7],
  "Surat, Gujarat": [797, 869, 44.1],
};

const STATES: Record<string, Row> = {
  "Andhra Pradesh": [25503, 22418, 84.2],
  "Arunachal Pradesh": [335, 326, 42.8],
  "Assam": [14148, 12070, 68.6],
  "Bihar": [20222, 22952, 37.5],
  "Chhattisgarh": [8693, 8035, 53.2],
  "Goa": [273, 286, 36.5],
  "Gujarat": [7731, 7805, 22.9],
  "Haryana": [16743, 15758, 110.3],
  "Himachal Pradesh": [1551, 1604, 43.5],
  "Jharkhand": [7678, 6989, 36.1],
  "Karnataka": [17813, 20336, 60.9],
  "Kerala": [15213, 16025, 86.1],
  "Madhya Pradesh": [32765, 32342, 76.8],
  "Maharashtra": [45331, 47101, 77.5],
  "Manipur": [248, 201, 12.5],
  "Meghalaya": [690, 628, 37.5],
  "Mizoram": [147, 184, 29.9],
  "Nagaland": [49, 56, 5.2],
  "Odisha": [23648, 25914, 112.4],
  "Punjab": [5572, 5258, 35.9],
  "Rajasthan": [45058, 45450, 114.8],
  "Sikkim": [179, 134, 41.0],
  "Tamil Nadu": [9207, 8943, 23.2],
  "Telangana": [22066, 23678, 124.9],
  "Tripura": [752, 791, 38.7],
  "Uttar Pradesh": [65743, 66381, 58.6],
  "Uttarakhand": [4337, 3808, 66.9],
  "West Bengal": [34738, 34691, 71.3],
  "Andaman and Nicobar Islands": [178, 205, 107.3],
  "Chandigarh": [325, 371, 65.2],
  "Dadra and Nagar Haveli and Daman and Diu": [126, 124, 28.4],
  "Delhi": [14247, 13439, 133.6],
  "Jammu and Kashmir": [3716, 3653, 56.2],
  "Ladakh": [15, 20, 15.2],
  "Lakshadweep": [16, 23, 69.7],
  "Puducherry": [200, 212, 24.4],
};

export const CRIME_SOURCE = "National Crime Records Bureau, Crime in India 2023";
export const CRIME_SOURCE_URL = "https://www.ncrb.gov.in/uploads/files/1CrimeinIndia2023PartI1.pdf";

export type CrimeFigure = {
  place: string;
  level: "city" | "state";
  cases2022: number;
  cases2023: number;
  rate: number;
  averageRate: number; // of the 19 cities, or of India
};

const CITY_ALIASES: Record<string, string> = {
  Bangalore: "Bengaluru",
  "New Delhi": "Delhi",
  "Kanpur Nagar": "Kanpur",
  Calcutta: "Kolkata",
  Cochin: "Kochi",
};

// The names come from OpenStreetMap's English address of a point. No match gives null:
// a figure for a different place must never be shown.
export function findCrimeFigure(address: { city?: string; state?: string }): CrimeFigure | null {
  const { state = "" } = address;
  const name = address.city ?? "";
  const city = state === "Delhi" ? "Delhi" : (CITY_ALIASES[name] ?? name);

  const cityRow = CITIES[`${city}, ${state}`];
  if (cityRow) return toFigure(city, "city", cityRow, 95.0);
  const stateRow = STATES[state];
  return stateRow ? toFigure(state, "state", stateRow, 66.2) : null;
}

const toFigure = (
  place: string,
  level: CrimeFigure["level"],
  [cases2022, cases2023, rate]: Row,
  averageRate: number
): CrimeFigure => ({ place, level, cases2022, cases2023, rate, averageRate });
