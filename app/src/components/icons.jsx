const PATHS = {
  check: "<path d=\"M5 12.5l4.5 4.5L19 7.5\"/>",
  clock: "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5.5l3.5 2\"/>",
  warn: "<path d=\"M12 3.5l9.5 17h-19z\"/><path d=\"M12 10v4.5M12 17.5v.1\"/>",
  bell: "<path d=\"M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15z\"/><path d=\"M10 21.5h4\"/>",
  down: "<path d=\"M6 9.5l6 6 6-6\"/>",
  doc: "<path d=\"M6 3h8l4 4v14H6z\"/><path d=\"M9 12h6M9 16h6\"/>",
  scan: "<path d=\"M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4\"/><path d=\"M4 12h16\"/>",
  lock: "<rect x=\"5\" y=\"11\" width=\"14\" height=\"9\" rx=\"1.5\"/><path d=\"M8 11V8a4 4 0 0 1 8 0v3\"/>",
  print: "<path d=\"M7 8V3h10v5M7 17H4V8h16v9h-3\"/><path d=\"M7 14h10v7H7z\"/>",
  up: "<path d=\"M12 16V4M7 9l5-5 5 5M4 20h16\"/>",
  x: "<path d=\"M6 6l12 12M18 6L6 18\"/>",
  back: "<path d=\"M15 5l-7 7 7 7\"/>",
  ext: "<path d=\"M9 5H5v14h14v-4M13 5h6v6M19 5l-8 8\"/>",
  plus: "<path d=\"M12 5v14M5 12h14\"/>",
}

// Fixed drawings from this file only, never text from outside.
export function Icon({ name, size = 20 }) {
  return (
    <svg
      aria-hidden="true"
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      dangerouslySetInnerHTML={{ __html: PATHS[name] }}
    />
  )
}
