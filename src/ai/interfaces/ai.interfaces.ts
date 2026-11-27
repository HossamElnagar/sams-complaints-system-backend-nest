export interface SummarizeRequest {
  complaint_text: string;
}

export interface SummarizeResponse {
  summary: string;
  original_text:string;
  status: string
}

export interface ClassifyRouteRequest {
  ticketId: string;
  subject: string;
  description: string;
  category?: string;
}

export interface ClassifyRouteResponse {
  recommendedBranch: string;
  recommendedDepartment: string;
  confidence: number;
}
