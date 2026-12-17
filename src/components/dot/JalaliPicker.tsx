"use client";

import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  dateOffset,
  formatJalaliParts,
  getTodayJalali,
  jalaliMonthLength,
  jalaliMonths,
  jalaliToGregorianText,
  jalaliWeekdayIndex,
  jalaliWeekdaysShort,
  normalizeDay,
  parseJalaliParts,
  toPersianDigits,
} from "@/lib/jalali";

type PickerProps = {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  disabled?: boolean;
  label?: string;
};

export default function JalaliPicker({ value, onChange, placeholder = "انتخاب تاریخ شمسی (مثلاً ۱۴۰۵/۰۹/۲۵)", disabled = false, label }: PickerProps) {
  const today = useMemo(() => parseJalaliParts(getTodayJalali()) ?? { year: 1405, month: 1, day: 1 }, []);
  const selected = useMemo(() => parseJalaliParts(value), [value]);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"day" | "month" | "year">("day");
  const [cursor, setCursor] = useState<{ year: number; month: number }>(() => ({
    year: selected?.year ?? today.year,
    month: selected?.month ?? today.month,
  }));
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.stopPropagation(); setOpen(false); }
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggleOpen = () => {
    if (disabled) return;
    if (!open) {
      const base = parseJalaliParts(value) ?? today;
      setCursor({ year: base.year, month: base.month });
      setMode("day");
    }
    setOpen((prev) => !prev);
  };

  const shiftMonth = (delta: number) => {
    setCursor((prev) => {
      let month = prev.month + delta;
      let year = prev.year;
      if (month > 12) { month = 1; year += 1; }
      if (month < 1) { month = 12; year -= 1; }
      return { year: Math.min(1550, Math.max(1320, year)), month };
    });
  };

  const pick = (year: number, month: number, day: number) => {
    onChange(toPersianDigits(formatJalaliParts(year, month, day)));
    setOpen(false);
  };

  const pickOffset = (days: number) => {
    const next = dateOffset(days);
    onChange(toPersianDigits(next));
    const parsed = parseJalaliParts(next);
    if (parsed) setCursor({ year: parsed.year, month: parsed.month });
    setOpen(false);
  };

  const firstWeekday = useMemo(() => jalaliWeekdayIndex(cursor.year, cursor.month, 1), [cursor.year, cursor.month]);
  const monthDays = useMemo(() => jalaliMonthLength(cursor.year, cursor.month), [cursor.year, cursor.month]);
  const yearBase = Math.floor(cursor.year / 12) * 12;
  const isInvalid = value.trim().length > 0 && !normalizeDay(value);
  const gregorian = selected ? jalaliToGregorianText(value) : null;

  return (
    <div className="jalali-wrap" ref={wrap}>
      <div className={`jalali-input-box${open ? " is-open" : ""}${isInvalid ? " is-invalid" : ""}`}>
        <button
          type="button"
          className="jalali-trigger"
          aria-label={label ? `باز کردن تقویم ${label}` : "باز کردن تقویم شمسی"}
          aria-expanded={open}
          disabled={disabled}
          onClick={toggleOpen}
        >
          <CalendarDays size={16} />
        </button>
        <input
          type="text"
          className="jalali-text"
          dir="auto"
          value={value}
          disabled={disabled}
          placeholder={placeholder}
          onFocus={() => {
            if (!open && !disabled) {
              const base = parseJalaliParts(value) ?? today;
              setCursor({ year: base.year, month: base.month });
              setMode("day");
              setOpen(true);
            }
          }}
          onChange={(e) => {
            const next = e.target.value;
            onChange(next);
            const parsed = parseJalaliParts(next);
            if (parsed) setCursor({ year: parsed.year, month: parsed.month });
          }}
        />
        {value && !disabled && (
          <button
            type="button"
            className="jalali-clear"
            aria-label="پاک کردن تاریخ"
            onClick={() => onChange("")}
          >
            <X size={14} />
          </button>
        )}
      </div>

      {open && (
        <div className="jalali-popover" role="dialog" aria-label="انتخاب تاریخ شمسی">
          <div className="jalali-head">
            <button
              type="button"
              className="jalali-nav"
              aria-label={mode === "year" ? "دوره سال قبل" : "ماه قبل"}
              onClick={() => mode === "year" ? setCursor((c) => ({ ...c, year: Math.max(1320, c.year - 12) })) : shiftMonth(-1)}
            >
              <ChevronRight size={16} />
            </button>

            <div className="jalali-title">
              <button
                type="button"
                className={mode === "month" ? "is-active" : ""}
                onClick={() => setMode(mode === "month" ? "day" : "month")}
              >
                {jalaliMonths[cursor.month - 1]}
              </button>
              <button
                type="button"
                className={mode === "year" ? "is-active" : ""}
                onClick={() => setMode(mode === "year" ? "day" : "year")}
              >
                {toPersianDigits(cursor.year)}
              </button>
            </div>

            <button
              type="button"
              className="jalali-nav"
              aria-label={mode === "year" ? "دوره سال بعد" : "ماه بعد"}
              onClick={() => mode === "year" ? setCursor((c) => ({ ...c, year: Math.min(1540, c.year + 12) })) : shiftMonth(1)}
            >
              <ChevronLeft size={16} />
            </button>
          </div>

          {mode === "day" && (
            <>
              <div className="jalali-weekdays" aria-hidden="true">
                {jalaliWeekdaysShort.map((d, idx) => (
                  <span key={d} className={idx === 6 ? "is-friday" : ""}>{d}</span>
                ))}
              </div>
              <div className="jalali-days">
                {Array.from({ length: firstWeekday }, (_, i) => <span key={`pad-${i}`} className="jalali-pad" />)}
                {Array.from({ length: monthDays }, (_, i) => {
                  const day = i + 1;
                  const isToday = cursor.year === today.year && cursor.month === today.month && day === today.day;
                  const isSelected = selected?.year === cursor.year && selected?.month === cursor.month && selected?.day === day;
                  const isFriday = (firstWeekday + i) % 7 === 6;
                  return (
                    <button
                      type="button"
                      key={day}
                      className={`jalali-day${isSelected ? " is-selected" : ""}${isToday ? " is-today" : ""}${isFriday ? " is-friday" : ""}`}
                      aria-label={`${toPersianDigits(day)} ${jalaliMonths[cursor.month - 1]} ${toPersianDigits(cursor.year)}`}
                      aria-pressed={isSelected}
                      onClick={() => pick(cursor.year, cursor.month, day)}
                    >
                      {toPersianDigits(day)}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {mode === "month" && (
            <div className="jalali-grid-pick">
              {jalaliMonths.map((name, idx) => (
                <button
                  type="button"
                  key={name}
                  className={cursor.month === idx + 1 ? "is-selected" : ""}
                  onClick={() => { setCursor((c) => ({ ...c, month: idx + 1 })); setMode("day"); }}
                >
                  {name}
                </button>
              ))}
            </div>
          )}

          {mode === "year" && (
            <div className="jalali-grid-pick">
              {Array.from({ length: 12 }, (_, idx) => {
                const yr = yearBase + idx;
                return (
                  <button
                    type="button"
                    key={yr}
                    className={cursor.year === yr ? "is-selected" : ""}
                    onClick={() => { setCursor((c) => ({ ...c, year: yr })); setMode("month"); }}
                  >
                    {toPersianDigits(yr)}
                  </button>
                );
              })}
            </div>
          )}

          <div className="jalali-presets">
            <button type="button" onClick={() => pickOffset(0)}>امروز</button>
            <button type="button" onClick={() => pickOffset(1)}>فردا</button>
            <button type="button" onClick={() => pickOffset(3)}>۳ روز بعد</button>
            <button type="button" onClick={() => pickOffset(7)}>هفته بعد</button>
            <button type="button" onClick={() => pickOffset(30)}>ماه بعد</button>
          </div>

          <div className="jalali-foot">
            <span dir="ltr">{gregorian || "تقویم رسمی شمسی"}</span>
            <button type="button" onClick={() => { setCursor({ year: today.year, month: today.month }); setMode("day"); }}>
              برو به امروز
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
