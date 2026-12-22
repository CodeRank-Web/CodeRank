import type { Program } from "@/lib/types";

export interface LiveRoomPanelProps {
  isAdmin: boolean;
  programs?: Program[];
  defaultProgramId?: string;
  defaultProgramName?: string;
  autoJoin?: boolean;
  initialRoomKind?: "program" | "review";
  initialRoomSlug?: string;
  isPopup?: boolean;
  isDocked?: boolean;
  onCallStateChange?: (active: boolean) => void;
  onReturnToRoom?: () => void;
}

export interface SessionState {
  token: string;
  url: string;
  roomName: string;
  roomLabel: string;
  participantName: string;
  role: string;
}

export interface RaisedHand {
  identity: string;
  name: string;
  raisedAt: number;
}

export interface QAItem {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAt: number;
  upvoters: string[];
  answered: boolean;
}

export interface PollOption {
  id: string;
  label: string;
}

export interface PollItem {
  id: string;
  question: string;
  createdBy: string;
  createdAt: number;
  closed: boolean;
  options: PollOption[];
  votes: Record<string, string>; // voterIdentity -> optionId
}

export type MeetPacket =
  | { type: "HAND_TOGGLE"; identity: string; name: string; raised: boolean; raisedAt: number }
  | { type: "HAND_LOWER_ALL" }
  | { type: "QA_ASK"; item: QAItem }
  | { type: "QA_UPVOTE"; questionId: string; voterId: string }
  | { type: "QA_ANSWER"; questionId: string; answered: boolean }
  | { type: "QA_DELETE"; questionId: string }
  | { type: "POLL_CREATE"; poll: PollItem }
  | { type: "POLL_VOTE"; pollId: string; optionId: string; voterId: string }
  | { type: "POLL_CLOSE"; pollId: string }
  | { type: "SYNC_REQUEST"; requesterId: string }
  | {
      type: "SYNC_STATE";
      raisedHands: RaisedHand[];
      questions: QAItem[];
      polls: PollItem[];
    };

export const MEET_TOPIC = "coderank_meet";
export const textEncoder = new TextEncoder();
export const textDecoder = new TextDecoder();

export function makeId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
