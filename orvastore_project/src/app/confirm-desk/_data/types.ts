export interface StaffMemberSummary {
  id: string;
  name: string;
  username: string;
  active?: boolean;
}

export interface MemberPayoutSummary {
  deliveredCount: number;
  openCount: number;
  payoutDzd: number;
  rateDzd: number;
}
