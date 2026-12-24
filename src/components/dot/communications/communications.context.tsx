"use client";
import { createContext, useContext } from "react";
import type { CommunicationEvent, CommunicationsFeatureProps, CommunicationsView, ConsentMap, HandoffRecord } from "./communications.types";

export type FeatureContextValue = {
  props: CommunicationsFeatureProps;
  view: CommunicationsView;
  leadId: string | null;
  queueId: string | null;
  mode: "single" | "group";
  localEvents: CommunicationEvent[];
  consents: ConsentMap | undefined;
  requestConsents?: (ids: string[]) => Promise<string | null>;
  go: (view: CommunicationsView, options?: { leadId?: string | null; queueId?: string | null; mode?: "single" | "group" }) => void;
  noteHandoff: (record: HandoffRecord, name: string, extra?: Partial<CommunicationEvent>) => void;
};
export const FeatureContext = createContext<FeatureContextValue | null>(null);
export function useComm() { const value = useContext(FeatureContext); if (!value) throw new Error("CommunicationsFeature context missing"); return value; }
