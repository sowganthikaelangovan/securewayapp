export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      contacts: {
        Row: {
          created_at: string
          id: string
          name: string
          phone: string
          relation: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          phone: string
          relation?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          phone?: string
          relation?: string
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          id: string
          lat: number
          lng: number
          name: string
          phone: string | null
          status: string
          updated_at: string
        }
        Insert: {
          id: string
          lat?: number
          lng?: number
          name?: string
          phone?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          id?: string
          lat?: number
          lng?: number
          name?: string
          phone?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      sos_alerts: {
        Row: {
          cleared_at: string | null
          created_at: string
          id: string
          lat: number
          lng: number
          msg: string
          status: string
          user_id: string
        }
        Insert: {
          cleared_at?: string | null
          created_at?: string
          id?: string
          lat: number
          lng: number
          msg?: string
          status?: string
          user_id: string
        }
        Update: {
          cleared_at?: string | null
          created_at?: string
          id?: string
          lat?: number
          lng?: number
          msg?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      safe_journeys: {
        Row: {
          created_at: string
          destination_lat: number
          destination_lng: number
          destination_name: string
          emergency_acknowledged_at: string | null
          emergency_acknowledged_by: string | null
          emergency_contact_ids: string[]
          emergency_contacts: Json
          emergency_triggered_at: string | null
          escalation_at: string
          estimated_duration_minutes: number
          expected_arrival_at: string
          grace_period_minutes: number
          id: string
          last_known_lat: number
          last_known_lng: number
          last_location_updated_at: string
          route_geometry: Json | null
          share_live_location: boolean
          start_lat: number
          start_lng: number
          start_name: string
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          destination_lat: number
          destination_lng: number
          destination_name: string
          emergency_acknowledged_at?: string | null
          emergency_acknowledged_by?: string | null
          emergency_contact_ids?: string[]
          emergency_contacts?: Json
          emergency_triggered_at?: string | null
          escalation_at: string
          estimated_duration_minutes?: number
          expected_arrival_at: string
          grace_period_minutes?: number
          id?: string
          last_known_lat: number
          last_known_lng: number
          last_location_updated_at?: string
          route_geometry?: Json | null
          share_live_location?: boolean
          start_lat: number
          start_lng: number
          start_name: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          destination_lat?: number
          destination_lng?: number
          destination_name?: string
          emergency_acknowledged_at?: string | null
          emergency_acknowledged_by?: string | null
          emergency_contact_ids?: string[]
          emergency_contacts?: Json
          emergency_triggered_at?: string | null
          escalation_at?: string
          estimated_duration_minutes?: number
          expected_arrival_at?: string
          grace_period_minutes?: number
          id?: string
          last_known_lat?: number
          last_known_lng?: number
          last_location_updated_at?: string
          route_geometry?: Json | null
          share_live_location?: boolean
          start_lat?: number
          start_lng?: number
          start_name?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      journey_location_logs: {
        Row: {
          id: string
          journey_id: string
          lat: number
          lng: number
          recorded_at: string
        }
        Insert: {
          id?: string
          journey_id: string
          lat: number
          lng: number
          recorded_at?: string
        }
        Update: {
          id?: string
          journey_id?: string
          lat?: number
          lng?: number
          recorded_at?: string
        }
        Relationships: []
      }
      journey_alerts: {
        Row: {
          attempts: number
          contact_name: string
          created_at: string
          id: string
          journey_id: string
          last_error: string | null
          next_attempt_at: string
          phone: string
          provider_id: string | null
          sent_at: string | null
          status: string
        }
        Insert: {
          attempts?: number
          contact_name: string
          created_at?: string
          id?: string
          journey_id: string
          last_error?: string | null
          next_attempt_at?: string
          phone: string
          provider_id?: string | null
          sent_at?: string | null
          status?: string
        }
        Update: {
          attempts?: number
          contact_name?: string
          created_at?: string
          id?: string
          journey_id?: string
          last_error?: string | null
          next_attempt_at?: string
          phone?: string
          provider_id?: string | null
          sent_at?: string | null
          status?: string
        }
        Relationships: []
      }
      journey_audit_logs: {
        Row: {
          created_at: string
          details: Json
          event_type: string
          id: string
          journey_id: string
        }
        Insert: {
          created_at?: string
          details?: Json
          event_type: string
          id?: string
          journey_id: string
        }
        Update: {
          created_at?: string
          details?: Json
          event_type?: string
          id?: string
          journey_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      circle_state: { Args: Record<PropertyKey, never>; Returns: Json }
      create_circle_code: { Args: { p_name: string }; Returns: Json }
      join_circle: { Args: { p_code: string; p_name: string }; Returns: Json }
      leave_circle: { Args: Record<PropertyKey, never>; Returns: undefined }
      save_push_token: { Args: { p_token: string }; Returns: undefined }
      raise_circle_alert: { Args: { p_lat: number | null; p_lng: number | null }; Returns: number }
      move_circle_alert: { Args: { p_lat: number; p_lng: number }; Returns: undefined }
      end_circle_alert: { Args: Record<PropertyKey, never>; Returns: undefined }
      check_overdue_safe_journeys: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      confirm_safe_arrival: {
        Args: {
          p_journey_id: string
          p_user_id: string
        }
        Returns: boolean
      }
      extend_safe_journey: {
        Args: {
          p_additional_minutes: number
          p_journey_id: string
          p_user_id: string
        }
        Returns: string
      }
      trigger_journey_emergency: {
        Args: {
          p_journey_id: string
          p_user_id: string
        }
        Returns: boolean
      }
      acknowledge_journey_emergency: {
        Args: {
          p_guardian_name: string
          p_journey_id: string
        }
        Returns: boolean
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
