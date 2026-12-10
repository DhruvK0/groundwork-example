// Demo firm seed data. Densities/coverages are typical published values (see docs/research/02).
// Prices are illustrative placeholders, not any supplier's pricing.
export const VENDORS = [
  { key: "stone", name: "Ridgeline Stone & Supply" },
  { key: "agg", name: "Valley Aggregates" },
  { key: "nursery", name: "Greenleaf Wholesale Nursery" },
  { key: "irr", name: "Hydro Irrigation Supply" },
  { key: "light", name: "Lumen Lighting Wholesale" },
  { key: "rent", name: "Metro Equipment Rental" },
  { key: "ready", name: "Northside Ready-Mix" },
];

type Item = {
  sku: string; name: string; type: "MATERIAL" | "LABOR" | "EQUIPMENT" | "SUB" | "OTHER"; category: string;
  estUnit: string; purchaseUnit: string; inc?: number;
  // conversion: 1 `from` = factor `to` (item specific)
  conv?: [string, string, number][];
  vendor?: string; alt?: string; // preferred vendor key, alternate vendor key
  price: number; // dollars per purchaseUnit (materials) or per estUnit (labor/equipment/sub)
  markup?: number; // percent
};

const MAT = 55, LAB = 85, EQ = 45, SUB = 25;
export const MAT_MARKUP = MAT;
export const ITEMS: Item[] = [
  // Aggregates & soils
  { sku: "AG-BASE34", name: '3/4" crushed base (road base)', type: "MATERIAL", category: "Aggregates", estUnit: "cuyd", purchaseUnit: "ton", inc: 0.5, conv: [["cuyd", "ton", 1.4]], vendor: "agg", alt: "stone", price: 32 },
  { sku: "AG-SAND", name: "Concrete sand (bedding)", type: "MATERIAL", category: "Aggregates", estUnit: "cuyd", purchaseUnit: "ton", inc: 0.5, conv: [["cuyd", "ton", 1.35]], vendor: "agg", alt: "stone", price: 38 },
  { sku: "AG-57", name: "#57 clean stone", type: "MATERIAL", category: "Aggregates", estUnit: "cuyd", purchaseUnit: "ton", inc: 0.5, conv: [["cuyd", "ton", 1.4]], vendor: "agg", price: 41 },
  { sku: "AG-89", name: "#8/#9 chip stone (permeable bedding)", type: "MATERIAL", category: "Aggregates", estUnit: "cuyd", purchaseUnit: "ton", inc: 0.5, conv: [["cuyd", "ton", 1.4]], vendor: "agg", price: 46 },
  { sku: "AG-PEA", name: "3/8\" pea gravel", type: "MATERIAL", category: "Aggregates", estUnit: "cuyd", purchaseUnit: "ton", inc: 0.5, conv: [["cuyd", "ton", 1.4]], vendor: "agg", price: 44 },
  { sku: "AG-RIVER", name: "River rock 1–3\"", type: "MATERIAL", category: "Aggregates", estUnit: "cuyd", purchaseUnit: "ton", inc: 0.5, conv: [["cuyd", "ton", 1.35]], vendor: "stone", price: 95 },
  { sku: "AG-DUST", name: "Stone dust (screenings)", type: "MATERIAL", category: "Aggregates", estUnit: "cuyd", purchaseUnit: "ton", inc: 0.5, conv: [["cuyd", "ton", 1.4]], vendor: "agg", price: 30 },
  { sku: "SO-TOP", name: "Screened topsoil", type: "MATERIAL", category: "Soils & mulch", estUnit: "cuyd", purchaseUnit: "cuyd", inc: 1, vendor: "agg", price: 42 },
  { sku: "SO-COMP", name: "Leaf compost", type: "MATERIAL", category: "Soils & mulch", estUnit: "cuyd", purchaseUnit: "cuyd", inc: 1, vendor: "agg", price: 48 },
  { sku: "SO-MULCH", name: "Double-shredded hardwood mulch", type: "MATERIAL", category: "Soils & mulch", estUnit: "cuyd", purchaseUnit: "cuyd", inc: 1, vendor: "agg", alt: "nursery", price: 38 },
  // Pavers & hardscape
  { sku: "PV-STD60", name: "Concrete paver 60mm, standard", type: "MATERIAL", category: "Pavers", estUnit: "sqft", purchaseUnit: "pallet", conv: [["pallet", "sqft", 110]], vendor: "stone", price: 495 },
  { sku: "PV-SLAB", name: "Large-format paver slab 24x24", type: "MATERIAL", category: "Pavers", estUnit: "sqft", purchaseUnit: "pallet", conv: [["pallet", "sqft", 96]], vendor: "stone", price: 720 },
  { sku: "PV-PERM", name: "Permeable paver 80mm", type: "MATERIAL", category: "Pavers", estUnit: "sqft", purchaseUnit: "pallet", conv: [["pallet", "sqft", 100]], vendor: "stone", price: 610 },
  { sku: "PV-EDGE", name: "Paver edge restraint (8 ft)", type: "MATERIAL", category: "Pavers", estUnit: "lf", purchaseUnit: "piece", conv: [["piece", "lf", 8]], vendor: "stone", price: 14 },
  { sku: "PV-POLY", name: "Polymeric sand, 50 lb", type: "MATERIAL", category: "Pavers", estUnit: "sqft", purchaseUnit: "bag", conv: [["bag", "sqft", 60]], vendor: "stone", price: 34 },
  { sku: "PV-FAB", name: "Woven geotextile 12.5'×300'", type: "MATERIAL", category: "Pavers", estUnit: "sqft", purchaseUnit: "roll", conv: [["roll", "sqft", 3750]], vendor: "stone", price: 310 },
  { sku: "ST-BLUE", name: "Bluestone flagging, irregular", type: "MATERIAL", category: "Natural stone", estUnit: "sqft", purchaseUnit: "ton", inc: 0.5, conv: [["ton", "sqft", 70]], vendor: "stone", price: 520 },
  { sku: "ST-TREAD", name: "Bluestone step tread 6'", type: "MATERIAL", category: "Natural stone", estUnit: "lf", purchaseUnit: "piece", conv: [["piece", "lf", 6]], vendor: "stone", price: 240 },
  { sku: "ST-VENEER", name: "Natural thin stone veneer", type: "MATERIAL", category: "Natural stone", estUnit: "sqft", purchaseUnit: "pallet", conv: [["pallet", "sqft", 100]], vendor: "stone", price: 1150 },
  // Walls
  { sku: "WL-BLOCK", name: "Segmental wall block 6×16 face", type: "MATERIAL", category: "Wall block", estUnit: "sqft", purchaseUnit: "piece", conv: [["sqft", "piece", 1.5]], vendor: "stone", price: 7.25 },
  { sku: "WL-CAP", name: "Wall cap 16\"", type: "MATERIAL", category: "Wall block", estUnit: "lf", purchaseUnit: "piece", conv: [["lf", "piece", 0.75]], vendor: "stone", price: 9.5 },
  { sku: "WL-ADH", name: "Masonry adhesive tube", type: "MATERIAL", category: "Wall block", estUnit: "lf", purchaseUnit: "piece", conv: [["piece", "lf", 15]], vendor: "stone", price: 8 },
  { sku: "WL-PIPE", name: "4\" perforated drain pipe w/ sock (100')", type: "MATERIAL", category: "Drainage", estUnit: "lf", purchaseUnit: "roll", conv: [["roll", "lf", 100]], vendor: "irr", price: 115 },
  { sku: "WL-CMU", name: "CMU block 8×8×16", type: "MATERIAL", category: "Masonry", estUnit: "sqft", purchaseUnit: "piece", conv: [["sqft", "piece", 1.125]], vendor: "stone", price: 2.9 },
  { sku: "CO-MIX", name: "Ready-mix concrete 4000 psi", type: "MATERIAL", category: "Concrete", estUnit: "cuyd", purchaseUnit: "cuyd", inc: 0.25, vendor: "ready", price: 185 },
  { sku: "CO-REBAR", name: "#4 rebar (20')", type: "MATERIAL", category: "Concrete", estUnit: "lf", purchaseUnit: "piece", conv: [["piece", "lf", 20]], vendor: "stone", price: 13 },
  { sku: "CO-TOP", name: "Granite countertop, fabricated", type: "MATERIAL", category: "Outdoor kitchen", estUnit: "sqft", purchaseUnit: "sqft", vendor: "stone", price: 78 },
  { sku: "OK-GRILL", name: "Built-in grill head 36\"", type: "MATERIAL", category: "Outdoor kitchen", estUnit: "ea", purchaseUnit: "ea", vendor: "stone", price: 2650 },
  { sku: "OK-DOOR", name: "Stainless access door", type: "MATERIAL", category: "Outdoor kitchen", estUnit: "ea", purchaseUnit: "ea", vendor: "stone", price: 340 },
  // Planting
  { sku: "PL-SHADE", name: "Shade tree 2–2.5\" cal B&B", type: "MATERIAL", category: "Plants", estUnit: "ea", purchaseUnit: "ea", vendor: "nursery", price: 285 },
  { sku: "PL-ORN", name: "Ornamental tree 6–7'", type: "MATERIAL", category: "Plants", estUnit: "ea", purchaseUnit: "ea", vendor: "nursery", price: 165 },
  { sku: "PL-EVG", name: "Evergreen shrub #5", type: "MATERIAL", category: "Plants", estUnit: "ea", purchaseUnit: "ea", vendor: "nursery", price: 42 },
  { sku: "PL-SHRUB", name: "Deciduous shrub #3", type: "MATERIAL", category: "Plants", estUnit: "ea", purchaseUnit: "ea", vendor: "nursery", price: 28 },
  { sku: "PL-PER", name: "Perennial #1", type: "MATERIAL", category: "Plants", estUnit: "ea", purchaseUnit: "ea", vendor: "nursery", price: 9.5 },
  { sku: "PL-GRASS", name: "Ornamental grass #2", type: "MATERIAL", category: "Plants", estUnit: "ea", purchaseUnit: "ea", vendor: "nursery", price: 16 },
  { sku: "PL-SOD", name: "Tall fescue sod", type: "MATERIAL", category: "Lawn", estUnit: "sqft", purchaseUnit: "pallet", conv: [["pallet", "sqft", 500]], vendor: "nursery", price: 210 },
  { sku: "PL-FERT", name: "Starter fertilizer (covers 5,000 sqft)", type: "MATERIAL", category: "Lawn", estUnit: "sqft", purchaseUnit: "bag", conv: [["bag", "sqft", 5000]], vendor: "nursery", price: 38 },
  { sku: "PL-EDGE", name: "Steel landscape edging 16'", type: "MATERIAL", category: "Plants", estUnit: "lf", purchaseUnit: "piece", conv: [["piece", "lf", 16]], vendor: "nursery", price: 62 },
  // Irrigation
  { sku: "IR-DRIP", name: "Drip line 1/2\" (250')", type: "MATERIAL", category: "Irrigation", estUnit: "lf", purchaseUnit: "roll", conv: [["roll", "lf", 250]], vendor: "irr", price: 78 },
  { sku: "IR-PVC", name: "1\" Sch 40 PVC (20')", type: "MATERIAL", category: "Irrigation", estUnit: "lf", purchaseUnit: "piece", conv: [["piece", "lf", 20]], vendor: "irr", price: 16 },
  { sku: "IR-VALVE", name: "Zone valve w/ box", type: "MATERIAL", category: "Irrigation", estUnit: "ea", purchaseUnit: "ea", vendor: "irr", price: 68 },
  { sku: "IR-CTRL", name: "Smart irrigation controller 8-zone", type: "MATERIAL", category: "Irrigation", estUnit: "ea", purchaseUnit: "ea", vendor: "irr", price: 245 },
  { sku: "IR-ROTOR", name: "Rotor head", type: "MATERIAL", category: "Irrigation", estUnit: "ea", purchaseUnit: "ea", vendor: "irr", price: 18 },
  // Lighting
  { sku: "LT-PATH", name: "Brass path light", type: "MATERIAL", category: "Lighting", estUnit: "ea", purchaseUnit: "ea", vendor: "light", price: 145 },
  { sku: "LT-UP", name: "Brass uplight", type: "MATERIAL", category: "Lighting", estUnit: "ea", purchaseUnit: "ea", vendor: "light", price: 128 },
  { sku: "LT-XFMR", name: "300W low-voltage transformer", type: "MATERIAL", category: "Lighting", estUnit: "ea", purchaseUnit: "ea", vendor: "light", price: 310 },
  { sku: "LT-WIRE", name: "12/2 low-voltage wire (250')", type: "MATERIAL", category: "Lighting", estUnit: "lf", purchaseUnit: "roll", conv: [["roll", "lf", 250]], vendor: "light", price: 118 },
  // Labor (burdened hourly rates)
  { sku: "LB-HARD", name: "Hardscape crew labor", type: "LABOR", category: "Labor", estUnit: "hr", purchaseUnit: "hr", price: 52, markup: LAB },
  { sku: "LB-LAND", name: "Landscape install labor", type: "LABOR", category: "Labor", estUnit: "hr", purchaseUnit: "hr", price: 44, markup: LAB },
  { sku: "LB-MASON", name: "Mason", type: "LABOR", category: "Labor", estUnit: "hr", purchaseUnit: "hr", price: 68, markup: LAB },
  { sku: "LB-OPER", name: "Equipment operator", type: "LABOR", category: "Labor", estUnit: "hr", purchaseUnit: "hr", price: 62, markup: LAB },
  { sku: "LB-IRR", name: "Irrigation technician", type: "LABOR", category: "Labor", estUnit: "hr", purchaseUnit: "hr", price: 58, markup: LAB },
  { sku: "LB-LIGHT", name: "Lighting technician", type: "LABOR", category: "Labor", estUnit: "hr", purchaseUnit: "hr", price: 58, markup: LAB },
  { sku: "LB-FORE", name: "Foreman / supervision", type: "LABOR", category: "Labor", estUnit: "hr", purchaseUnit: "hr", price: 66, markup: LAB },
  // Equipment
  { sku: "EQ-MINI", name: "Mini excavator", type: "EQUIPMENT", category: "Equipment", estUnit: "day", purchaseUnit: "day", vendor: "rent", price: 340, markup: EQ },
  { sku: "EQ-SKID", name: "Compact track loader", type: "EQUIPMENT", category: "Equipment", estUnit: "day", purchaseUnit: "day", vendor: "rent", price: 310, markup: EQ },
  { sku: "EQ-PLATE", name: "Plate compactor", type: "EQUIPMENT", category: "Equipment", estUnit: "day", purchaseUnit: "day", vendor: "rent", price: 95, markup: EQ },
  { sku: "EQ-SAW", name: "Wet saw / cut-off saw", type: "EQUIPMENT", category: "Equipment", estUnit: "day", purchaseUnit: "day", vendor: "rent", price: 80, markup: EQ },
  { sku: "EQ-HAUL", name: "Spoil haul-off & disposal", type: "EQUIPMENT", category: "Equipment", estUnit: "cuyd", purchaseUnit: "load", conv: [["load", "cuyd", 10]], price: 32, markup: EQ },
  // Subs & other
  { sku: "SB-ELEC", name: "Electrician (GFCI circuit)", type: "SUB", category: "Subcontractors", estUnit: "ls", purchaseUnit: "ls", price: 1450, markup: SUB },
  { sku: "SB-GAS", name: "Gas line plumber", type: "SUB", category: "Subcontractors", estUnit: "ls", purchaseUnit: "ls", price: 1800, markup: SUB },
  { sku: "OT-PERMIT", name: "Permit & inspection fees", type: "OTHER", category: "Other", estUnit: "ls", purchaseUnit: "ls", price: 450, markup: 0 },
];

export type AsmDef = { name: string; category: string; description: string; primaryUnit: string; inputs: [string, string, string | null, number][]; components: [string, string, number?][] };
// inputs: [key, label, unit, default]; components: [sku, formula, waste%]
export const ASSEMBLIES: AsmDef[] = [
  {
    name: "Paver patio", category: "Hardscape", primaryUnit: "sqft",
    description: "Excavate, geotextile, compacted base, 1\" bedding sand, 60mm pavers, edge restraint, polymeric sand, haul-off.",
    inputs: [["area", "Patio area", "sqft", 400], ["base_depth", "Base depth", "in", 6], ["edge", "Edge restraint length", "lf", 60], ["access", "Access factor (1 = easy)", null, 1], ["pattern", "Pattern/cut factor (1 = simple)", null, 1]],
    components: [
      ["EQ-SKID", "max(1, ceil(area / 600))"],
      ["LB-OPER", "area * (base_depth + 3.4) / 324 / 3 * access"],
      ["EQ-HAUL", "area * (base_depth + 3.4) / 324", 25],
      ["PV-FAB", "area", 10],
      ["AG-BASE34", "area * base_depth / 324", 20],
      ["AG-SAND", "area * 1 / 324", 10],
      ["PV-STD60", "area", 8],
      ["PV-EDGE", "edge", 5],
      ["PV-POLY", "area"],
      ["EQ-PLATE", "max(1, ceil(area / 500))"],
      ["EQ-SAW", "max(1, ceil(area / 500))"],
      ["LB-HARD", "area * 0.11 * access * pattern"],
      ["LB-FORE", "area * 0.015"],
    ],
  },
  {
    name: "Permeable paver driveway", category: "Hardscape", primaryUnit: "sqft",
    description: "Open-graded #57 sub-base, #8 bedding, permeable pavers, chip-stone joints.",
    inputs: [["area", "Area", "sqft", 800], ["base_depth", "#57 base depth", "in", 10], ["edge", "Edge length", "lf", 120], ["access", "Access factor", null, 1]],
    components: [
      ["EQ-MINI", "max(1, ceil(area / 700))"],
      ["LB-OPER", "area * (base_depth + 5) / 324 / 3 * access"],
      ["EQ-HAUL", "area * (base_depth + 5) / 324", 25],
      ["PV-FAB", "area * 1.2", 10],
      ["AG-57", "area * base_depth / 324", 15],
      ["AG-89", "area * 2 / 324", 10],
      ["PV-PERM", "area", 6],
      ["PV-EDGE", "edge", 5],
      ["EQ-PLATE", "max(1, ceil(area / 500))"],
      ["LB-HARD", "area * 0.12 * access"],
      ["LB-FORE", "area * 0.015"],
    ],
  },
  {
    name: "Segmental retaining wall", category: "Walls", primaryUnit: "sqft",
    description: "Leveling pad, block, 12\" drainage zone, perforated drain, caps glued.",
    inputs: [["length", "Wall length", "lf", 40], ["height", "Exposed height", "ft", 3], ["buried", "Buried course height", "ft", 0.5], ["access", "Access factor", null, 1]],
    components: [
      ["EQ-MINI", "max(1, ceil(length / 40))"],
      ["AG-BASE34", "length * 2 * 0.5 / 27", 15],
      ["WL-BLOCK", "length * (height + buried)", 4],
      ["WL-CAP", "length", 5],
      ["WL-ADH", "length"],
      ["AG-57", "length * (height + buried) * 1 / 27", 10],
      ["WL-PIPE", "length", 5],
      ["PV-FAB", "length * (height + 2)", 10],
      ["EQ-PLATE", "max(1, ceil(length / 50))"],
      ["LB-HARD", "length * (height + buried) * 0.32 * access"],
      ["LB-OPER", "length * 0.12 * access"],
      ["LB-FORE", "length * (height + buried) * 0.04"],
    ],
  },
  {
    name: "Bluestone patio on stone dust", category: "Hardscape", primaryUnit: "sqft",
    description: "Irregular bluestone set on compacted base and stone dust; joints swept.",
    inputs: [["area", "Patio area", "sqft", 300], ["base_depth", "Base depth", "in", 4], ["access", "Access factor", null, 1]],
    components: [
      ["LB-OPER", "area * (base_depth + 3) / 324 / 3 * access"],
      ["EQ-HAUL", "area * (base_depth + 3) / 324", 25],
      ["AG-BASE34", "area * base_depth / 324", 20],
      ["AG-DUST", "area * 1.5 / 324", 15],
      ["ST-BLUE", "area", 12],
      ["EQ-PLATE", "1"],
      ["EQ-SAW", "1"],
      ["LB-MASON", "area * 0.14 * access"],
      ["LB-HARD", "area * 0.08 * access"],
    ],
  },
  {
    name: "Concrete pad", category: "Hardscape", primaryUnit: "sqft",
    description: "Formed slab on compacted base with #4 rebar grid.",
    inputs: [["area", "Slab area", "sqft", 200], ["thickness", "Slab thickness", "in", 4], ["base_depth", "Base depth", "in", 4]],
    components: [
      ["AG-BASE34", "area * base_depth / 324", 20],
      ["CO-MIX", "area * thickness / 324", 7],
      ["CO-REBAR", "area * 0.55", 10],
      ["EQ-PLATE", "1"],
      ["LB-HARD", "area * 0.09"],
      ["LB-FORE", "area * 0.02"],
    ],
  },
  {
    name: "Planting bed", category: "Planting", primaryUnit: "sqft",
    description: "Bed prep with compost, plant mix, steel edging and 3\" mulch. Plants added as count inputs.",
    inputs: [["area", "Bed area", "sqft", 500], ["edge", "Steel edging", "lf", 80], ["shrubs", "Shrubs (#3)", "ea", 12], ["evergreens", "Evergreens (#5)", "ea", 6], ["perennials", "Perennials (#1)", "ea", 40], ["grasses", "Grasses (#2)", "ea", 10]],
    components: [
      ["SO-COMP", "area * 2 / 324", 10],
      ["SO-MULCH", "area * 3 / 324", 10],
      ["PL-EDGE", "edge", 5],
      ["PL-SHRUB", "shrubs"],
      ["PL-EVG", "evergreens"],
      ["PL-PER", "perennials"],
      ["PL-GRASS", "grasses"],
      ["LB-LAND", "area * 0.02 + edge * 0.08 + shrubs * 0.35 + evergreens * 0.5 + perennials * 0.1 + grasses * 0.15"],
    ],
  },
  {
    name: "Sod lawn", category: "Planting", primaryUnit: "sqft",
    description: "Grade, 4\" topsoil, starter fertilizer, fescue sod, roll.",
    inputs: [["area", "Lawn area", "sqft", 2000], ["topsoil_depth", "Topsoil depth", "in", 4]],
    components: [
      ["SO-TOP", "area * topsoil_depth / 324", 10],
      ["PL-FERT", "area"],
      ["PL-SOD", "area", 5],
      ["EQ-SKID", "max(1, ceil(area / 4000))"],
      ["LB-LAND", "area * 0.012"],
      ["LB-OPER", "area * 0.003"],
    ],
  },
  {
    name: "Drip irrigation zones", category: "Irrigation", primaryUnit: "ea",
    description: "Drip zones with valves, PVC mainline and smart controller.",
    inputs: [["zones", "Zones", "ea", 3], ["drip", "Drip line", "lf", 600], ["main", "Mainline", "lf", 120], ["controller", "Controller (0/1)", "ea", 1]],
    components: [
      ["IR-VALVE", "zones"],
      ["IR-DRIP", "drip", 5],
      ["IR-PVC", "main", 10],
      ["IR-CTRL", "controller"],
      ["LB-IRR", "zones * 3 + drip * 0.02 + main * 0.06 + controller * 2"],
    ],
  },
  {
    name: "Low-voltage lighting", category: "Lighting", primaryUnit: "ea",
    description: "Path and up lights, wire run, transformer(s) sized ~10 fixtures each.",
    inputs: [["path", "Path lights", "ea", 8], ["up", "Uplights", "ea", 6], ["wire", "Wire per fixture", "lf", 25]],
    components: [
      ["LT-PATH", "path"],
      ["LT-UP", "up"],
      ["LT-XFMR", "max(1, ceil((path + up) / 10))"],
      ["LT-WIRE", "(path + up) * wire", 10],
      ["LB-LIGHT", "(path + up) * 1.25 + 2"],
    ],
  },
  {
    name: "Outdoor kitchen island", category: "Outdoor kitchen", primaryUnit: "lf",
    description: "Footing, CMU core, stone veneer, granite top, grill, access doors, gas and electric subs.",
    inputs: [["length", "Island length", "lf", 10], ["grills", "Grill heads", "ea", 1], ["doors", "Access doors", "ea", 2]],
    components: [
      ["CO-MIX", "length * 3 * 1 / 27", 10],
      ["CO-REBAR", "length * 4", 10],
      ["WL-CMU", "length * 3 * 2 + 3 * 3 * 2", 5],
      ["ST-VENEER", "length * 3 + 3 * 3 * 2", 10],
      ["CO-TOP", "length * 2.5"],
      ["OK-GRILL", "grills"],
      ["OK-DOOR", "doors"],
      ["LB-MASON", "length * 9"],
      ["LB-HARD", "length * 3"],
      ["SB-GAS", "1"],
      ["SB-ELEC", "1"],
    ],
  },
];
