export type ButtonLook = "copper" | "onDark" | "onCopper";

const LOOKS: Record<ButtonLook, string> = {
  copper: "bg-copper text-on-copper",
  onDark: "bg-night-copper text-on-night-copper",
  onCopper: "bg-[#f5f0e8] text-[#6d3c12]",
};

export function buttonClass(look: ButtonLook = "copper", large = false): string {
  const size = large ? "min-h-14 px-8 text-lg" : "min-h-11 px-5 text-base";
  return `inline-flex items-center justify-center gap-2 rounded-lg font-semibold hover:brightness-108 ${size} ${LOOKS[look]}`;
}
