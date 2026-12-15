"use client";

import { Plus, Trash2, ChevronRight } from "lucide-react";
import type { SyllabusUnit } from "@/types";
import {
  createEmptySubtopic,
  createEmptyTopic,
  createEmptyUnit,
} from "@/lib/syllabus/parse-syllabus";

interface SyllabusEditorProps {
  units: SyllabusUnit[];
  onChange: (units: SyllabusUnit[]) => void;
  /** Tightens spacing for the import preview where many subjects are shown. */
  compact?: boolean;
}

const inputClass =
  "w-full px-2.5 py-1.5 rounded-[8px] bg-[#141414] border border-[#262626] focus:border-[#383838] text-[12px] sm:text-[13px] text-[#E5E5E5] placeholder:text-[#525252] focus:outline-none transition-all duration-200";

/**
 * Controlled editor for units → topics → subtopics.
 * Reused by the manual Add Subject form and the CUIMS import preview.
 */
export function SyllabusEditor({ units, onChange, compact = false }: SyllabusEditorProps) {
  const update = (next: SyllabusUnit[]) => onChange(next);

  const addUnit = () => update([...units, createEmptyUnit(`Unit ${units.length + 1}`)]);

  const setUnitTitle = (unitId: string, title: string) =>
    update(units.map((unit) => (unit.id === unitId ? { ...unit, title } : unit)));

  const removeUnit = (unitId: string) =>
    update(units.filter((unit) => unit.id !== unitId));

  const addTopic = (unitId: string) =>
    update(
      units.map((unit) =>
        unit.id === unitId ? { ...unit, topics: [...unit.topics, createEmptyTopic("")] } : unit
      )
    );

  const setTopicTitle = (unitId: string, topicId: string, title: string) =>
    update(
      units.map((unit) =>
        unit.id === unitId
          ? { ...unit, topics: unit.topics.map((topic) => (topic.id === topicId ? { ...topic, title } : topic)) }
          : unit
      )
    );

  const removeTopic = (unitId: string, topicId: string) =>
    update(
      units.map((unit) =>
        unit.id === unitId
          ? { ...unit, topics: unit.topics.filter((topic) => topic.id !== topicId) }
          : unit
      )
    );

  const addSubtopic = (unitId: string, topicId: string) =>
    update(
      units.map((unit) =>
        unit.id === unitId
          ? {
              ...unit,
              topics: unit.topics.map((topic) =>
                topic.id === topicId
                  ? { ...topic, subtopics: [...topic.subtopics, createEmptySubtopic("")] }
                  : topic
              ),
            }
          : unit
      )
    );

  const setSubtopicTitle = (unitId: string, topicId: string, subId: string, title: string) =>
    update(
      units.map((unit) =>
        unit.id === unitId
          ? {
              ...unit,
              topics: unit.topics.map((topic) =>
                topic.id === topicId
                  ? { ...topic, subtopics: topic.subtopics.map((sub) => (sub.id === subId ? { ...sub, title } : sub)) }
                  : topic
              ),
            }
          : unit
      )
    );

  const removeSubtopic = (unitId: string, topicId: string, subId: string) =>
    update(
      units.map((unit) =>
        unit.id === unitId
          ? {
              ...unit,
              topics: unit.topics.map((topic) =>
                topic.id === topicId
                  ? { ...topic, subtopics: topic.subtopics.filter((sub) => sub.id !== subId) }
                  : topic
              ),
            }
          : unit
      )
    );

  const smallBtn =
    "inline-flex items-center gap-1 text-[11px] font-medium text-[#A1A1AA] hover:text-white transition-colors";

  return (
    <div className={compact ? "space-y-2" : "space-y-3"}>
      {units.map((unit) => (
        <div key={unit.id} className="rounded-[10px] border border-[#262626] bg-[#161616] p-2.5 space-y-2">
          <div className="flex items-center gap-2">
            <ChevronRight className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
            <input
              type="text"
              value={unit.title}
              onChange={(e) => setUnitTitle(unit.id, e.target.value)}
              placeholder="Unit title"
              className={inputClass}
            />
            <button
              type="button"
              onClick={() => removeUnit(unit.id)}
              aria-label="Remove unit"
              className="shrink-0 p-1.5 rounded text-[#71717A] hover:text-[#E05252] hover:bg-[#E05252]/10 transition-colors"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>

          <div className="pl-5 space-y-2">
            {unit.topics.map((topic) => (
              <div key={topic.id} className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={topic.title}
                    onChange={(e) => setTopicTitle(unit.id, topic.id, e.target.value)}
                    placeholder="Topic title"
                    className={inputClass}
                  />
                  <button
                    type="button"
                    onClick={() => addSubtopic(unit.id, topic.id)}
                    title="Add subtopic"
                    aria-label="Add subtopic"
                    className="shrink-0 p-1.5 rounded text-[#71717A] hover:text-[#E5E5E5] hover:bg-white/[0.06] transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeTopic(unit.id, topic.id)}
                    aria-label="Remove topic"
                    className="shrink-0 p-1.5 rounded text-[#71717A] hover:text-[#E05252] hover:bg-[#E05252]/10 transition-colors"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>

                {topic.subtopics.map((sub) => (
                  <div key={sub.id} className="flex items-center gap-2 pl-4">
                    <span className="w-1 h-1 rounded-full bg-[#525252] shrink-0" />
                    <input
                      type="text"
                      value={sub.title}
                      onChange={(e) => setSubtopicTitle(unit.id, topic.id, sub.id, e.target.value)}
                      placeholder="Subtopic"
                      className={inputClass}
                    />
                    <button
                      type="button"
                      onClick={() => removeSubtopic(unit.id, topic.id, sub.id)}
                      aria-label="Remove subtopic"
                      className="shrink-0 p-1.5 rounded text-[#71717A] hover:text-[#E05252] hover:bg-[#E05252]/10 transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            ))}

            <button type="button" onClick={() => addTopic(unit.id)} className={smallBtn}>
              <Plus className="w-3 h-3" /> Add topic
            </button>
          </div>
        </div>
      ))}

      <button
        type="button"
        onClick={addUnit}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] border border-dashed border-[#333] text-[12px] font-medium text-[#A1A1AA] hover:text-[#E5E5E5] hover:border-[#454545] transition-colors"
      >
        <Plus className="w-3.5 h-3.5" /> Add unit
      </button>
    </div>
  );
}
