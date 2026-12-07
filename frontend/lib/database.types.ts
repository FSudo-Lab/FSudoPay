/**
 * Snapshot of public Supabase tables after migration 020.
 * The UI talks to FastAPI (`api.ts`), not these tables.
 */
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      employees: {
        Row: {
          id: string;
          name: string;
          position: string;
          department: string;
          per_day_fee: number;
          work_days: number[];
          created_at: string;
          deleted_at: string | null;
          inactive_reason: string;
          inactive_notes: string;
        };
        Insert: {
          id: string;
          name: string;
          position: string;
          department?: string;
          per_day_fee: number;
          work_days?: number[];
          created_at?: string;
          deleted_at?: string | null;
          inactive_reason?: string;
          inactive_notes?: string;
        };
        Update: {
          id?: string;
          name?: string;
          position?: string;
          department?: string;
          per_day_fee?: number;
          work_days?: number[];
          created_at?: string;
          deleted_at?: string | null;
          inactive_reason?: string;
          inactive_notes?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          id: string;
          name: string;
          role: "admin" | "employee";
          employee_id: string | null;
          position: string;
          location: string;
          phone: string;
          photo: string;
          created_at: string;
        };
        Insert: {
          id: string;
          name: string;
          role?: "admin" | "employee";
          employee_id?: string | null;
          position?: string;
          location?: string;
          phone?: string;
          photo?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          role?: "admin" | "employee";
          employee_id?: string | null;
          position?: string;
          location?: string;
          phone?: string;
          photo?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "profiles_employee_id_fkey";
            columns: ["employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["id"];
          },
        ];
      };
      attendance: {
        Row: {
          employee_id: string;
          work_date: string;
          time_in: string | null;
          time_out: string | null;
          breaks: Json;
          per_day_fee: number | null;
        };
        Insert: {
          employee_id: string;
          work_date: string;
          time_in?: string | null;
          time_out?: string | null;
          breaks?: Json;
          per_day_fee?: number | null;
        };
        Update: {
          employee_id?: string;
          work_date?: string;
          time_in?: string | null;
          time_out?: string | null;
          breaks?: Json;
          per_day_fee?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "attendance_employee_id_fkey";
            columns: ["employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["id"];
          },
        ];
      };
      staff_attendance: {
        Row: {
          user_id: string;
          work_date: string;
          time_in: string | null;
          time_out: string | null;
          breaks: Json;
        };
        Insert: {
          user_id: string;
          work_date: string;
          time_in?: string | null;
          time_out?: string | null;
          breaks?: Json;
        };
        Update: {
          user_id?: string;
          work_date?: string;
          time_in?: string | null;
          time_out?: string | null;
          breaks?: Json;
        };
        Relationships: [];
      };
      payments: {
        Row: {
          employee_id: string;
          month: string;
          paid: boolean;
          total_override: number | null;
        };
        Insert: {
          employee_id: string;
          month: string;
          paid?: boolean;
          total_override?: number | null;
        };
        Update: {
          employee_id?: string;
          month?: string;
          paid?: boolean;
          total_override?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "payments_employee_id_fkey";
            columns: ["employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["id"];
          },
        ];
      };
      job_roles: {
        Row: {
          id: string;
          title: string;
          per_day_fee: number | null;
          work_days: number[];
        };
        Insert: {
          id: string;
          title: string;
          per_day_fee?: number | null;
          work_days?: number[];
        };
        Update: {
          id?: string;
          title?: string;
          per_day_fee?: number | null;
          work_days?: number[];
        };
        Relationships: [];
      };
      company_settings: {
        Row: {
          id: boolean;
          ot_hourly_rate: number;
          holiday_day_rate: number;
          company_name: string;
        };
        Insert: {
          id?: boolean;
          ot_hourly_rate: number;
          holiday_day_rate?: number;
          company_name?: string;
        };
        Update: {
          id?: boolean;
          ot_hourly_rate?: number;
          holiday_day_rate?: number;
          company_name?: string;
        };
        Relationships: [];
      };
      holidays: {
        Row: { holiday_date: string };
        Insert: { holiday_date: string };
        Update: { holiday_date?: string };
        Relationships: [];
      };
      notifications: {
        Row: {
          id: string;
          title: string;
          message: string;
          kind: string;
          created_at: string;
          read: boolean;
        };
        Insert: {
          id: string;
          title: string;
          message: string;
          kind?: string;
          created_at?: string;
          read?: boolean;
        };
        Update: {
          id?: string;
          title?: string;
          message?: string;
          kind?: string;
          created_at?: string;
          read?: boolean;
        };
        Relationships: [];
      };
      reports: {
        Row: {
          id: string;
          title: string;
          period: string;
          summary: string;
        };
        Insert: {
          id: string;
          title: string;
          period: string;
          summary?: string;
        };
        Update: {
          id?: string;
          title?: string;
          period?: string;
          summary?: string;
        };
        Relationships: [];
      };
      report_lines: {
        Row: {
          id: number;
          report_id: string;
          sort_order: number;
          label: string;
          value: string;
        };
        Insert: {
          id?: number;
          report_id: string;
          sort_order: number;
          label: string;
          value: string;
        };
        Update: {
          id?: number;
          report_id?: string;
          sort_order?: number;
          label?: string;
          value?: string;
        };
        Relationships: [
          {
            foreignKeyName: "report_lines_report_id_fkey";
            columns: ["report_id"];
            isOneToOne: false;
            referencedRelation: "reports";
            referencedColumns: ["id"];
          },
        ];
      };
      employee_requests: {
        Row: {
          id: string;
          employee_id: string;
          type: "leave" | "overtime" | "half-day";
          start_date: string;
          end_date: string;
          reason: string;
          status: "pending" | "approved" | "rejected";
          decision_note: string;
          attachment_name: string;
          attachment_data: string;
          schedule: Json;
          decided_at: string | null;
          created_at: string;
        };
        Insert: {
          id: string;
          employee_id: string;
          type: "leave" | "overtime" | "half-day";
          start_date: string;
          end_date: string;
          reason?: string;
          status?: "pending" | "approved" | "rejected";
          decision_note?: string;
          attachment_name?: string;
          attachment_data?: string;
          schedule?: Json;
          decided_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          employee_id?: string;
          type?: "leave" | "overtime" | "half-day";
          start_date?: string;
          end_date?: string;
          reason?: string;
          status?: "pending" | "approved" | "rejected";
          decision_note?: string;
          attachment_name?: string;
          attachment_data?: string;
          schedule?: Json;
          decided_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "employee_requests_employee_id_fkey";
            columns: ["employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["id"];
          },
        ];
      };
      hr_overtime_requests: {
        Row: {
          id: string;
          employee_id: string;
          work_date: string;
          day_length: "whole" | "half";
          reason: string;
          status: "pending" | "accepted" | "rejected";
          decision_note: string;
          decided_at: string | null;
          created_at: string;
        };
        Insert: {
          id: string;
          employee_id: string;
          work_date: string;
          day_length: "whole" | "half";
          reason?: string;
          status?: "pending" | "accepted" | "rejected";
          decision_note?: string;
          decided_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          employee_id?: string;
          work_date?: string;
          day_length?: "whole" | "half";
          reason?: string;
          status?: "pending" | "accepted" | "rejected";
          decision_note?: string;
          decided_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "hr_overtime_requests_employee_id_fkey";
            columns: ["employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: Record<string, never>;
    Functions: {
      is_admin: { Args: Record<string, never>; Returns: boolean };
      current_employee_id: { Args: Record<string, never>; Returns: string };
    };
    Enums: Record<string, never>;
  };
};
