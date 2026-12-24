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
      audit_log: {
        Row: {
          action: string
          actor_name: string | null
          actor_user_id: string | null
          after: Json | null
          before: Json | null
          created_at: string | null
          entity_id: string | null
          entity_table: string
          id: string
          org_id: string | null
          org_name: string | null
          pool_id: string | null
          pool_name: string | null
          reason: string | null
          row_count: number
        }
        Insert: {
          action: string
          actor_name?: string | null
          actor_user_id?: string | null
          after?: Json | null
          before?: Json | null
          created_at?: string | null
          entity_id?: string | null
          entity_table: string
          id?: string
          org_id?: string | null
          org_name?: string | null
          pool_id?: string | null
          pool_name?: string | null
          reason?: string | null
          row_count?: number
        }
        Update: {
          action?: string
          actor_name?: string | null
          actor_user_id?: string | null
          after?: Json | null
          before?: Json | null
          created_at?: string | null
          entity_id?: string | null
          entity_table?: string
          id?: string
          org_id?: string | null
          org_name?: string | null
          pool_id?: string | null
          pool_name?: string | null
          reason?: string | null
          row_count?: number
        }
        Relationships: []
      }
      bb_bowl_picks: {
        Row: {
          created_at: string | null
          entry_id: string
          id: string
          picked_team_id: string | null
          pool_game_id: string
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          entry_id: string
          id?: string
          picked_team_id?: string | null
          pool_game_id: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          entry_id?: string
          id?: string
          picked_team_id?: string | null
          pool_game_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bb_bowl_picks_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "bb_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bb_bowl_picks_picked_team_id_fkey"
            columns: ["picked_team_id"]
            isOneToOne: false
            referencedRelation: "bb_teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bb_bowl_picks_pool_game_id_fkey"
            columns: ["pool_game_id"]
            isOneToOne: false
            referencedRelation: "bb_pool_games"
            referencedColumns: ["id"]
          },
        ]
      }
      bb_cfp_entry_picks: {
        Row: {
          created_at: string | null
          entry_id: string
          id: string
          picked_team_id: string | null
          slot_key: string
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          entry_id: string
          id?: string
          picked_team_id?: string | null
          slot_key: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          entry_id?: string
          id?: string
          picked_team_id?: string | null
          slot_key?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bb_cfp_entry_picks_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "bb_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bb_cfp_entry_picks_picked_team_id_fkey"
            columns: ["picked_team_id"]
            isOneToOne: false
            referencedRelation: "bb_teams"
            referencedColumns: ["id"]
          },
        ]
      }
      bb_cfp_pool_byes: {
        Row: {
          created_at: string | null
          id: string
          pool_id: string
          seed: number
          team_id: string | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          pool_id: string
          seed: number
          team_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          pool_id?: string
          seed?: number
          team_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bb_cfp_pool_byes_pool_id_fkey"
            columns: ["pool_id"]
            isOneToOne: false
            referencedRelation: "pools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bb_cfp_pool_byes_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "bb_teams"
            referencedColumns: ["id"]
          },
        ]
      }
      bb_cfp_pool_config: {
        Row: {
          cfp_lock_at: string
          created_at: string | null
          pool_id: string
          template_id: string
        }
        Insert: {
          cfp_lock_at: string
          created_at?: string | null
          pool_id: string
          template_id: string
        }
        Update: {
          cfp_lock_at?: string
          created_at?: string | null
          pool_id?: string
          template_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bb_cfp_pool_config_pool_id_fkey"
            columns: ["pool_id"]
            isOneToOne: true
            referencedRelation: "pools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bb_cfp_pool_config_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "bb_cfp_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      bb_cfp_pool_round1: {
        Row: {
          created_at: string | null
          game_id: string | null
          id: string
          pool_id: string
          slot_key: string
          team_a_id: string | null
          team_b_id: string | null
        }
        Insert: {
          created_at?: string | null
          game_id?: string | null
          id?: string
          pool_id: string
          slot_key: string
          team_a_id?: string | null
          team_b_id?: string | null
        }
        Update: {
          created_at?: string | null
          game_id?: string | null
          id?: string
          pool_id?: string
          slot_key?: string
          team_a_id?: string | null
          team_b_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bb_cfp_pool_round1_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "bb_games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bb_cfp_pool_round1_pool_id_fkey"
            columns: ["pool_id"]
            isOneToOne: false
            referencedRelation: "pools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bb_cfp_pool_round1_team_a_id_fkey"
            columns: ["team_a_id"]
            isOneToOne: false
            referencedRelation: "bb_teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bb_cfp_pool_round1_team_b_id_fkey"
            columns: ["team_b_id"]
            isOneToOne: false
            referencedRelation: "bb_teams"
            referencedColumns: ["id"]
          },
        ]
      }
      bb_cfp_pool_slot_games: {
        Row: {
          created_at: string | null
          game_id: string
          id: string
          pool_id: string
          slot_key: string
        }
        Insert: {
          created_at?: string | null
          game_id: string
          id?: string
          pool_id: string
          slot_key: string
        }
        Update: {
          created_at?: string | null
          game_id?: string
          id?: string
          pool_id?: string
          slot_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "bb_cfp_pool_slot_games_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "bb_games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bb_cfp_pool_slot_games_pool_id_fkey"
            columns: ["pool_id"]
            isOneToOne: false
            referencedRelation: "pools"
            referencedColumns: ["id"]
          },
        ]
      }
      bb_cfp_template_slots: {
        Row: {
          created_at: string | null
          depends_on_slot_a: string | null
          depends_on_slot_b: string | null
          display_order: number | null
          id: string
          round: string
          slot_key: string
          template_id: string
        }
        Insert: {
          created_at?: string | null
          depends_on_slot_a?: string | null
          depends_on_slot_b?: string | null
          display_order?: number | null
          id?: string
          round: string
          slot_key: string
          template_id: string
        }
        Update: {
          created_at?: string | null
          depends_on_slot_a?: string | null
          depends_on_slot_b?: string | null
          display_order?: number | null
          id?: string
          round?: string
          slot_key?: string
          template_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bb_cfp_template_slots_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "bb_cfp_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      bb_cfp_templates: {
        Row: {
          created_at: string | null
          description: string | null
          id: string
          name: string
        }
        Insert: {
          created_at?: string | null
          description?: string | null
          id?: string
          name: string
        }
        Update: {
          created_at?: string | null
          description?: string | null
          id?: string
          name?: string
        }
        Relationships: []
      }
      bb_entries: {
        Row: {
          created_at: string | null
          id: string
          pool_id: string
          user_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          pool_id: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          pool_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bb_entries_pool_id_fkey"
            columns: ["pool_id"]
            isOneToOne: false
            referencedRelation: "pools"
            referencedColumns: ["id"]
          },
        ]
      }
      bb_games: {
        Row: {
          away_score: number | null
          away_team_id: string | null
          external_game_id: string
          external_source: string
          game_name: string | null
          home_score: number | null
          home_spread: number | null
          home_team_id: string | null
          id: string
          kickoff_at: string | null
          status: string
          updated_at: string | null
        }
        Insert: {
          away_score?: number | null
          away_team_id?: string | null
          external_game_id: string
          external_source: string
          game_name?: string | null
          home_score?: number | null
          home_spread?: number | null
          home_team_id?: string | null
          id?: string
          kickoff_at?: string | null
          status?: string
          updated_at?: string | null
        }
        Update: {
          away_score?: number | null
          away_team_id?: string | null
          external_game_id?: string
          external_source?: string
          game_name?: string | null
          home_score?: number | null
          home_spread?: number | null
          home_team_id?: string | null
          id?: string
          kickoff_at?: string | null
          status?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bb_games_away_team_id_fkey"
            columns: ["away_team_id"]
            isOneToOne: false
            referencedRelation: "bb_teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bb_games_home_team_id_fkey"
            columns: ["home_team_id"]
            isOneToOne: false
            referencedRelation: "bb_teams"
            referencedColumns: ["id"]
          },
        ]
      }
      bb_pool_games: {
        Row: {
          created_at: string | null
          game_id: string
          id: string
          kind: string
          label: string | null
          pool_id: string
        }
        Insert: {
          created_at?: string | null
          game_id: string
          id?: string
          kind: string
          label?: string | null
          pool_id: string
        }
        Update: {
          created_at?: string | null
          game_id?: string
          id?: string
          kind?: string
          label?: string | null
          pool_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bb_pool_games_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "bb_games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bb_pool_games_pool_id_fkey"
            columns: ["pool_id"]
            isOneToOne: false
            referencedRelation: "pools"
            referencedColumns: ["id"]
          },
        ]
      }
      bb_teams: {
        Row: {
          abbrev: string | null
          color: string | null
          created_at: string | null
          id: string
          logo_url: string | null
          name: string
        }
        Insert: {
          abbrev?: string | null
          color?: string | null
          created_at?: string | null
          id?: string
          logo_url?: string | null
          name: string
        }
        Update: {
          abbrev?: string | null
          color?: string | null
          created_at?: string | null
          id?: string
          logo_url?: string | null
          name?: string
        }
        Relationships: []
      }
      bowl_entrants: {
        Row: {
          access_token: string
          active: boolean
          bowl_pool_id: string
          confirmation_error: string | null
          confirmation_sent_at: string | null
          created_at: string
          email: string
          id: string
          last_seen_at: string | null
          name: string
          repick_notice_error: string | null
          repick_notice_sent_at: string | null
        }
        Insert: {
          access_token?: string
          active?: boolean
          bowl_pool_id: string
          confirmation_error?: string | null
          confirmation_sent_at?: string | null
          created_at?: string
          email: string
          id?: string
          last_seen_at?: string | null
          name: string
          repick_notice_error?: string | null
          repick_notice_sent_at?: string | null
        }
        Update: {
          access_token?: string
          active?: boolean
          bowl_pool_id?: string
          confirmation_error?: string | null
          confirmation_sent_at?: string | null
          created_at?: string
          email?: string
          id?: string
          last_seen_at?: string | null
          name?: string
          repick_notice_error?: string | null
          repick_notice_sent_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bowl_entrants_bowl_pool_id_fkey"
            columns: ["bowl_pool_id"]
            isOneToOne: false
            referencedRelation: "bowl_pools"
            referencedColumns: ["id"]
          },
        ]
      }
      bowl_entries: {
        Row: {
          bowl_pool_id: string
          entrant_id: string
          entry_name: string
          id: string
          submitted_at: string
          tiebreaker: number
          updated_at: string
          verified: boolean
        }
        Insert: {
          bowl_pool_id: string
          entrant_id: string
          entry_name: string
          id?: string
          submitted_at?: string
          tiebreaker: number
          updated_at?: string
          verified?: boolean
        }
        Update: {
          bowl_pool_id?: string
          entrant_id?: string
          entry_name?: string
          id?: string
          submitted_at?: string
          tiebreaker?: number
          updated_at?: string
          verified?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "bowl_entries_bowl_pool_id_fkey"
            columns: ["bowl_pool_id"]
            isOneToOne: false
            referencedRelation: "bowl_pools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bowl_entries_entrant_id_fkey"
            columns: ["entrant_id"]
            isOneToOne: false
            referencedRelation: "bowl_entrants"
            referencedColumns: ["id"]
          },
        ]
      }
      bowl_games: {
        Row: {
          away_score: number | null
          away_team: Json | null
          bowl_pool_id: string
          bracket_slot: string | null
          clock: string | null
          espn_event_id: string | null
          home_score: number | null
          home_team: Json | null
          id: string
          included: boolean
          kickoff_at: string | null
          kickoff_tbd: boolean
          last_synced_at: string | null
          name: string
          odds_details: string | null
          odds_provider: string | null
          pending_change: Json | null
          period: number | null
          reopened_at: string | null
          round: string
          status: string
          void_reason: string | null
          voided: boolean
        }
        Insert: {
          away_score?: number | null
          away_team?: Json | null
          bowl_pool_id: string
          bracket_slot?: string | null
          clock?: string | null
          espn_event_id?: string | null
          home_score?: number | null
          home_team?: Json | null
          id?: string
          included?: boolean
          kickoff_at?: string | null
          kickoff_tbd?: boolean
          last_synced_at?: string | null
          name: string
          odds_details?: string | null
          odds_provider?: string | null
          pending_change?: Json | null
          period?: number | null
          reopened_at?: string | null
          round: string
          status?: string
          void_reason?: string | null
          voided?: boolean
        }
        Update: {
          away_score?: number | null
          away_team?: Json | null
          bowl_pool_id?: string
          bracket_slot?: string | null
          clock?: string | null
          espn_event_id?: string | null
          home_score?: number | null
          home_team?: Json | null
          id?: string
          included?: boolean
          kickoff_at?: string | null
          kickoff_tbd?: boolean
          last_synced_at?: string | null
          name?: string
          odds_details?: string | null
          odds_provider?: string | null
          pending_change?: Json | null
          period?: number | null
          reopened_at?: string | null
          round?: string
          status?: string
          void_reason?: string | null
          voided?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "bowl_games_bowl_pool_id_fkey"
            columns: ["bowl_pool_id"]
            isOneToOne: false
            referencedRelation: "bowl_pools"
            referencedColumns: ["id"]
          },
        ]
      }
      bowl_picks: {
        Row: {
          entry_id: string
          game_id: string
          team_id: string
        }
        Insert: {
          entry_id: string
          game_id: string
          team_id: string
        }
        Update: {
          entry_id?: string
          game_id?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bowl_picks_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "bowl_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bowl_picks_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "bowl_games"
            referencedColumns: ["id"]
          },
        ]
      }
      bowl_pools: {
        Row: {
          allow_edits: boolean
          created_at: string
          entries_open: boolean
          id: string
          last_sync_error: string | null
          last_synced_at: string | null
          lock_at: string | null
          lock_at_override: boolean
          max_entries_per_email: number
          playoff_seeds: Json
          pool_id: string
          public_slug: string
          season_year: number
          seeds_confirmed: boolean
          sync_claimed_at: string | null
        }
        Insert: {
          allow_edits?: boolean
          created_at?: string
          entries_open?: boolean
          id?: string
          last_sync_error?: string | null
          last_synced_at?: string | null
          lock_at?: string | null
          lock_at_override?: boolean
          max_entries_per_email?: number
          playoff_seeds?: Json
          pool_id: string
          public_slug: string
          season_year: number
          seeds_confirmed?: boolean
          sync_claimed_at?: string | null
        }
        Update: {
          allow_edits?: boolean
          created_at?: string
          entries_open?: boolean
          id?: string
          last_sync_error?: string | null
          last_synced_at?: string | null
          lock_at?: string | null
          lock_at_override?: boolean
          max_entries_per_email?: number
          playoff_seeds?: Json
          pool_id?: string
          public_slug?: string
          season_year?: number
          seeds_confirmed?: boolean
          sync_claimed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bowl_pools_pool_id_fkey"
            columns: ["pool_id"]
            isOneToOne: true
            referencedRelation: "pools"
            referencedColumns: ["id"]
          },
        ]
      }
      gp_entries: {
        Row: {
          created_at: string | null
          created_by: string | null
          edit_token: string | null
          edit_token_expires_at: string | null
          entry_name: string | null
          entry_number: number | null
          id: string
          participant_email: string | null
          participant_name: string | null
          pool_id: string
          submitted_at: string | null
          user_id: string | null
          verified: boolean | null
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          edit_token?: string | null
          edit_token_expires_at?: string | null
          entry_name?: string | null
          entry_number?: number | null
          id?: string
          participant_email?: string | null
          participant_name?: string | null
          pool_id: string
          submitted_at?: string | null
          user_id?: string | null
          verified?: boolean | null
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          edit_token?: string | null
          edit_token_expires_at?: string | null
          entry_name?: string | null
          entry_number?: number | null
          id?: string
          participant_email?: string | null
          participant_name?: string | null
          pool_id?: string
          submitted_at?: string | null
          user_id?: string | null
          verified?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "gp_entries_pool_id_fkey"
            columns: ["pool_id"]
            isOneToOne: false
            referencedRelation: "pools"
            referencedColumns: ["id"]
          },
        ]
      }
      gp_entry_picks: {
        Row: {
          created_at: string | null
          entry_id: string
          golfer_id: string
          id: string
        }
        Insert: {
          created_at?: string | null
          entry_id: string
          golfer_id: string
          id?: string
        }
        Update: {
          created_at?: string | null
          entry_id?: string
          golfer_id?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "gp_entry_picks_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "gp_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gp_entry_picks_golfer_id_fkey"
            columns: ["golfer_id"]
            isOneToOne: false
            referencedRelation: "gp_golfers"
            referencedColumns: ["id"]
          },
        ]
      }
      gp_golfer_results: {
        Row: {
          golfer_id: string
          id: string
          made_cut: boolean | null
          position: string | null
          round_1: number | null
          round_2: number | null
          round_3: number | null
          round_4: number | null
          status: string | null
          thru: number | null
          to_par: number | null
          total_score: number | null
          tournament_id: string
          updated_at: string | null
        }
        Insert: {
          golfer_id: string
          id?: string
          made_cut?: boolean | null
          position?: string | null
          round_1?: number | null
          round_2?: number | null
          round_3?: number | null
          round_4?: number | null
          status?: string | null
          thru?: number | null
          to_par?: number | null
          total_score?: number | null
          tournament_id: string
          updated_at?: string | null
        }
        Update: {
          golfer_id?: string
          id?: string
          made_cut?: boolean | null
          position?: string | null
          round_1?: number | null
          round_2?: number | null
          round_3?: number | null
          round_4?: number | null
          status?: string | null
          thru?: number | null
          to_par?: number | null
          total_score?: number | null
          tournament_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "gp_golfer_results_golfer_id_fkey"
            columns: ["golfer_id"]
            isOneToOne: false
            referencedRelation: "gp_golfers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gp_golfer_results_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "gp_tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      gp_golfers: {
        Row: {
          country: string | null
          created_at: string | null
          external_player_id: string | null
          headshot_url: string | null
          id: string
          name: string
          owgr_rank: number | null
          updated_at: string | null
        }
        Insert: {
          country?: string | null
          created_at?: string | null
          external_player_id?: string | null
          headshot_url?: string | null
          id?: string
          name: string
          owgr_rank?: number | null
          updated_at?: string | null
        }
        Update: {
          country?: string | null
          created_at?: string | null
          external_player_id?: string | null
          headshot_url?: string | null
          id?: string
          name?: string
          owgr_rank?: number | null
          updated_at?: string | null
        }
        Relationships: []
      }
      gp_pools: {
        Row: {
          created_at: string | null
          demo_mode: boolean | null
          id: string
          min_tier_points: number | null
          picks_lock_at: string | null
          pool_id: string
          public_entries_enabled: boolean | null
          public_slug: string | null
          tournament_id: string | null
        }
        Insert: {
          created_at?: string | null
          demo_mode?: boolean | null
          id?: string
          min_tier_points?: number | null
          picks_lock_at?: string | null
          pool_id: string
          public_entries_enabled?: boolean | null
          public_slug?: string | null
          tournament_id?: string | null
        }
        Update: {
          created_at?: string | null
          demo_mode?: boolean | null
          id?: string
          min_tier_points?: number | null
          picks_lock_at?: string | null
          pool_id?: string
          public_entries_enabled?: boolean | null
          public_slug?: string | null
          tournament_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "gp_pools_pool_id_fkey"
            columns: ["pool_id"]
            isOneToOne: true
            referencedRelation: "pools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gp_pools_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "gp_tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      gp_tier_assignments: {
        Row: {
          created_at: string | null
          golfer_id: string
          id: string
          pool_id: string
          tier_value: number
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          golfer_id: string
          id?: string
          pool_id: string
          tier_value: number
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          golfer_id?: string
          id?: string
          pool_id?: string
          tier_value?: number
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "gp_tier_assignments_golfer_id_fkey"
            columns: ["golfer_id"]
            isOneToOne: false
            referencedRelation: "gp_golfers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gp_tier_assignments_pool_id_fkey"
            columns: ["pool_id"]
            isOneToOne: false
            referencedRelation: "gp_pools"
            referencedColumns: ["id"]
          },
        ]
      }
      gp_tournament_field: {
        Row: {
          created_at: string | null
          golfer_id: string
          id: string
          status: string | null
          tournament_id: string
        }
        Insert: {
          created_at?: string | null
          golfer_id: string
          id?: string
          status?: string | null
          tournament_id: string
        }
        Update: {
          created_at?: string | null
          golfer_id?: string
          id?: string
          status?: string | null
          tournament_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "gp_tournament_field_golfer_id_fkey"
            columns: ["golfer_id"]
            isOneToOne: false
            referencedRelation: "gp_golfers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gp_tournament_field_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "gp_tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      gp_tournaments: {
        Row: {
          course_name: string | null
          created_at: string | null
          cut_round: number | null
          end_date: string
          external_tournament_id: string | null
          id: string
          name: string
          par: number | null
          start_date: string
          status: string | null
          updated_at: string | null
          venue: string | null
        }
        Insert: {
          course_name?: string | null
          created_at?: string | null
          cut_round?: number | null
          end_date: string
          external_tournament_id?: string | null
          id?: string
          name: string
          par?: number | null
          start_date: string
          status?: string | null
          updated_at?: string | null
          venue?: string | null
        }
        Update: {
          course_name?: string | null
          created_at?: string | null
          cut_round?: number | null
          end_date?: string
          external_tournament_id?: string | null
          id?: string
          name?: string
          par?: number | null
          start_date?: string
          status?: string | null
          updated_at?: string | null
          venue?: string | null
        }
        Relationships: []
      }
      join_links: {
        Row: {
          created_at: string | null
          created_by: string | null
          expires_at: string | null
          id: string
          max_uses: number | null
          pool_id: string
          token: string
          uses: number | null
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          expires_at?: string | null
          id?: string
          max_uses?: number | null
          pool_id: string
          token: string
          uses?: number | null
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          expires_at?: string | null
          id?: string
          max_uses?: number | null
          pool_id?: string
          token?: string
          uses?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "join_links_pool_id_fkey"
            columns: ["pool_id"]
            isOneToOne: false
            referencedRelation: "pools"
            referencedColumns: ["id"]
          },
        ]
      }
      mm_entries: {
        Row: {
          assigned_region: string | null
          assigned_seed: number | null
          created_at: string
          current_team_id: string | null
          display_name: string | null
          eliminated: boolean
          eliminated_round: string | null
          email: string | null
          id: string
          mm_pool_id: string
          original_team_id: string | null
          status: string
          total_payout: number
          updated_at: string
          user_id: string | null
          verified: boolean
        }
        Insert: {
          assigned_region?: string | null
          assigned_seed?: number | null
          created_at?: string
          current_team_id?: string | null
          display_name?: string | null
          eliminated?: boolean
          eliminated_round?: string | null
          email?: string | null
          id?: string
          mm_pool_id: string
          original_team_id?: string | null
          status?: string
          total_payout?: number
          updated_at?: string
          user_id?: string | null
          verified?: boolean
        }
        Update: {
          assigned_region?: string | null
          assigned_seed?: number | null
          created_at?: string
          current_team_id?: string | null
          display_name?: string | null
          eliminated?: boolean
          eliminated_round?: string | null
          email?: string | null
          id?: string
          mm_pool_id?: string
          original_team_id?: string | null
          status?: string
          total_payout?: number
          updated_at?: string
          user_id?: string | null
          verified?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "mm_entries_current_team_id_fkey"
            columns: ["current_team_id"]
            isOneToOne: false
            referencedRelation: "mm_pool_teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mm_entries_mm_pool_id_fkey"
            columns: ["mm_pool_id"]
            isOneToOne: false
            referencedRelation: "mm_pools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mm_entries_original_team_id_fkey"
            columns: ["original_team_id"]
            isOneToOne: false
            referencedRelation: "mm_pool_teams"
            referencedColumns: ["id"]
          },
        ]
      }
      mm_entry_payouts: {
        Row: {
          created_at: string
          entry_id: string
          id: string
          mm_pool_id: string
          payout_amount: number
          round: string
        }
        Insert: {
          created_at?: string
          entry_id: string
          id?: string
          mm_pool_id: string
          payout_amount: number
          round: string
        }
        Update: {
          created_at?: string
          entry_id?: string
          id?: string
          mm_pool_id?: string
          payout_amount?: number
          round?: string
        }
        Relationships: [
          {
            foreignKeyName: "mm_entry_payouts_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "mm_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mm_entry_payouts_mm_pool_id_fkey"
            columns: ["mm_pool_id"]
            isOneToOne: false
            referencedRelation: "mm_pools"
            referencedColumns: ["id"]
          },
        ]
      }
      mm_games: {
        Row: {
          advancing_entry_id: string | null
          created_at: string
          external_game_id: string | null
          game_number: number | null
          higher_seed_entry_id: string | null
          higher_seed_score: number | null
          higher_seed_team_id: string | null
          id: string
          last_synced_at: string | null
          lower_seed_entry_id: string | null
          lower_seed_score: number | null
          lower_seed_team_id: string | null
          mm_pool_id: string
          region: string | null
          round: string
          scheduled_time: string | null
          spread: number | null
          spread_covering_team_id: string | null
          status: string
          updated_at: string
          winning_team_id: string | null
        }
        Insert: {
          advancing_entry_id?: string | null
          created_at?: string
          external_game_id?: string | null
          game_number?: number | null
          higher_seed_entry_id?: string | null
          higher_seed_score?: number | null
          higher_seed_team_id?: string | null
          id?: string
          last_synced_at?: string | null
          lower_seed_entry_id?: string | null
          lower_seed_score?: number | null
          lower_seed_team_id?: string | null
          mm_pool_id: string
          region?: string | null
          round: string
          scheduled_time?: string | null
          spread?: number | null
          spread_covering_team_id?: string | null
          status?: string
          updated_at?: string
          winning_team_id?: string | null
        }
        Update: {
          advancing_entry_id?: string | null
          created_at?: string
          external_game_id?: string | null
          game_number?: number | null
          higher_seed_entry_id?: string | null
          higher_seed_score?: number | null
          higher_seed_team_id?: string | null
          id?: string
          last_synced_at?: string | null
          lower_seed_entry_id?: string | null
          lower_seed_score?: number | null
          lower_seed_team_id?: string | null
          mm_pool_id?: string
          region?: string | null
          round?: string
          scheduled_time?: string | null
          spread?: number | null
          spread_covering_team_id?: string | null
          status?: string
          updated_at?: string
          winning_team_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mm_games_advancing_entry_id_fkey"
            columns: ["advancing_entry_id"]
            isOneToOne: false
            referencedRelation: "mm_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mm_games_higher_seed_entry_id_fkey"
            columns: ["higher_seed_entry_id"]
            isOneToOne: false
            referencedRelation: "mm_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mm_games_higher_seed_team_id_fkey"
            columns: ["higher_seed_team_id"]
            isOneToOne: false
            referencedRelation: "mm_pool_teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mm_games_lower_seed_entry_id_fkey"
            columns: ["lower_seed_entry_id"]
            isOneToOne: false
            referencedRelation: "mm_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mm_games_lower_seed_team_id_fkey"
            columns: ["lower_seed_team_id"]
            isOneToOne: false
            referencedRelation: "mm_pool_teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mm_games_mm_pool_id_fkey"
            columns: ["mm_pool_id"]
            isOneToOne: false
            referencedRelation: "mm_pools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mm_games_spread_covering_team_id_fkey"
            columns: ["spread_covering_team_id"]
            isOneToOne: false
            referencedRelation: "mm_pool_teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mm_games_winning_team_id_fkey"
            columns: ["winning_team_id"]
            isOneToOne: false
            referencedRelation: "mm_pool_teams"
            referencedColumns: ["id"]
          },
        ]
      }
      mm_pool_teams: {
        Row: {
          created_at: string
          eliminated: boolean
          eliminated_round: string | null
          external_team_id: string | null
          id: string
          mm_pool_id: string
          region: string
          seed: number
          team_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          eliminated?: boolean
          eliminated_round?: string | null
          external_team_id?: string | null
          id?: string
          mm_pool_id: string
          region: string
          seed: number
          team_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          eliminated?: boolean
          eliminated_round?: string | null
          external_team_id?: string | null
          id?: string
          mm_pool_id?: string
          region?: string
          seed?: number
          team_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mm_pool_teams_mm_pool_id_fkey"
            columns: ["mm_pool_id"]
            isOneToOne: false
            referencedRelation: "mm_pools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mm_pool_teams_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "bb_teams"
            referencedColumns: ["id"]
          },
        ]
      }
      mm_pools: {
        Row: {
          auto_sync_enabled: boolean
          champion_payout_pct: number
          created_at: string
          draw_completed: boolean
          draw_completed_at: string | null
          elite8_payout_pct: number
          final4_payout_pct: number
          id: string
          last_bracket_sync: string | null
          last_odds_sync: string | null
          pool_id: string
          public_slug: string | null
          push_rule: string
          runnerup_payout_pct: number
          sweet16_payout_pct: number
          teams_linked: boolean
          tournament_year: number
          updated_at: string
        }
        Insert: {
          auto_sync_enabled?: boolean
          champion_payout_pct?: number
          created_at?: string
          draw_completed?: boolean
          draw_completed_at?: string | null
          elite8_payout_pct?: number
          final4_payout_pct?: number
          id?: string
          last_bracket_sync?: string | null
          last_odds_sync?: string | null
          pool_id: string
          public_slug?: string | null
          push_rule?: string
          runnerup_payout_pct?: number
          sweet16_payout_pct?: number
          teams_linked?: boolean
          tournament_year?: number
          updated_at?: string
        }
        Update: {
          auto_sync_enabled?: boolean
          champion_payout_pct?: number
          created_at?: string
          draw_completed?: boolean
          draw_completed_at?: string | null
          elite8_payout_pct?: number
          final4_payout_pct?: number
          id?: string
          last_bracket_sync?: string | null
          last_odds_sync?: string | null
          pool_id?: string
          public_slug?: string | null
          push_rule?: string
          runnerup_payout_pct?: number
          sweet16_payout_pct?: number
          teams_linked?: boolean
          tournament_year?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mm_pools_pool_id_fkey"
            columns: ["pool_id"]
            isOneToOne: true
            referencedRelation: "pools"
            referencedColumns: ["id"]
          },
        ]
      }
      nd_entries: {
        Row: {
          access_token: string
          active: boolean
          created_at: string
          display_name: string | null
          email: string
          id: string
          invite_sent_at: string | null
          joined_week: number
          last_seen_at: string | null
          nd_pool_id: string
          updated_at: string
        }
        Insert: {
          access_token?: string
          active?: boolean
          created_at?: string
          display_name?: string | null
          email: string
          id?: string
          invite_sent_at?: string | null
          joined_week?: number
          last_seen_at?: string | null
          nd_pool_id: string
          updated_at?: string
        }
        Update: {
          access_token?: string
          active?: boolean
          created_at?: string
          display_name?: string | null
          email?: string
          id?: string
          invite_sent_at?: string | null
          joined_week?: number
          last_seen_at?: string | null
          nd_pool_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "nd_entries_nd_pool_id_fkey"
            columns: ["nd_pool_id"]
            isOneToOne: false
            referencedRelation: "nd_pools"
            referencedColumns: ["id"]
          },
        ]
      }
      nd_games: {
        Row: {
          away_abbr: string
          away_logo: string | null
          away_score: number | null
          away_team: string
          clock: string | null
          created_at: string
          espn_game_id: string
          home_abbr: string
          home_logo: string | null
          home_score: number | null
          home_team: string
          id: string
          kickoff_at: string
          last_synced_at: string | null
          neutral_site: boolean
          odds_details: string | null
          odds_provider: string | null
          over_under: number | null
          spread: number | null
          period: number | null
          qualifies: boolean
          season_year: number
          status: string
          updated_at: string
          venue: string | null
          week_number: number
          winner: string | null
        }
        Insert: {
          away_abbr: string
          away_logo?: string | null
          away_score?: number | null
          away_team: string
          clock?: string | null
          created_at?: string
          espn_game_id: string
          home_abbr: string
          home_logo?: string | null
          home_score?: number | null
          home_team: string
          id?: string
          kickoff_at: string
          last_synced_at?: string | null
          neutral_site?: boolean
          odds_details?: string | null
          odds_provider?: string | null
          over_under?: number | null
          spread?: number | null
          period?: number | null
          qualifies?: boolean
          season_year: number
          status?: string
          updated_at?: string
          venue?: string | null
          week_number: number
          winner?: string | null
        }
        Update: {
          away_abbr?: string
          away_logo?: string | null
          away_score?: number | null
          away_team?: string
          clock?: string | null
          created_at?: string
          espn_game_id?: string
          home_abbr?: string
          home_logo?: string | null
          home_score?: number | null
          home_team?: string
          id?: string
          kickoff_at?: string
          last_synced_at?: string | null
          neutral_site?: boolean
          odds_details?: string | null
          odds_provider?: string | null
          over_under?: number | null
          spread?: number | null
          period?: number | null
          qualifies?: boolean
          season_year?: number
          status?: string
          updated_at?: string
          venue?: string | null
          week_number?: number
          winner?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nd_games_season_year_week_number_fkey"
            columns: ["season_year", "week_number"]
            isOneToOne: false
            referencedRelation: "nd_weeks"
            referencedColumns: ["season_year", "week_number"]
          },
        ]
      }
      nd_picks: {
        Row: {
          created_at: string
          entry_id: string
          game_id: string
          id: string
          selection: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          entry_id: string
          game_id: string
          id?: string
          selection: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          entry_id?: string
          game_id?: string
          id?: string
          selection?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "nd_picks_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "nd_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nd_picks_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "nd_games"
            referencedColumns: ["id"]
          },
        ]
      }
      nd_pools: {
        Row: {
          allow_midseason_join: boolean
          created_at: string
          grand_prize_week: number
          id: string
          playoff_week: number
          pool_id: string
          public_slug: string | null
          reminder_hours_before_lock: number
          reminders_enabled: boolean
          season_year: number
          self_join_enabled: boolean
          updated_at: string
        }
        Insert: {
          allow_midseason_join?: boolean
          created_at?: string
          grand_prize_week?: number
          id?: string
          playoff_week?: number
          pool_id: string
          public_slug?: string | null
          reminder_hours_before_lock?: number
          reminders_enabled?: boolean
          season_year?: number
          self_join_enabled?: boolean
          updated_at?: string
        }
        Update: {
          allow_midseason_join?: boolean
          created_at?: string
          grand_prize_week?: number
          id?: string
          playoff_week?: number
          pool_id?: string
          public_slug?: string | null
          reminder_hours_before_lock?: number
          reminders_enabled?: boolean
          season_year?: number
          self_join_enabled?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "nd_pools_pool_id_fkey"
            columns: ["pool_id"]
            isOneToOne: true
            referencedRelation: "pools"
            referencedColumns: ["id"]
          },
        ]
      }
      nd_week_scores: {
        Row: {
          computed_at: string
          correct_picks: number
          entry_id: string
          finalized: boolean
          id: string
          is_perfect: boolean
          picks_made: number
          points: number
          qualifying_picks: number
          season_year: number
          week_number: number
        }
        Insert: {
          computed_at?: string
          correct_picks?: number
          entry_id: string
          finalized?: boolean
          id?: string
          is_perfect?: boolean
          picks_made?: number
          points?: number
          qualifying_picks?: number
          season_year: number
          week_number: number
        }
        Update: {
          computed_at?: string
          correct_picks?: number
          entry_id?: string
          finalized?: boolean
          id?: string
          is_perfect?: boolean
          picks_made?: number
          points?: number
          qualifying_picks?: number
          season_year?: number
          week_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "nd_week_scores_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "nd_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      nd_weeks: {
        Row: {
          created_at: string
          finalized_at: string | null
          first_kickoff_at: string | null
          flash_prize_enabled: boolean
          flash_prize_locked_at: string | null
          flash_prize_note: string | null
          id: string
          last_kickoff_at: string | null
          lock_at: string
          season_year: number
          status: string
          sync_claimed_at: string | null
          sync_failed_at: string | null
          updated_at: string
          week_number: number
        }
        Insert: {
          created_at?: string
          finalized_at?: string | null
          first_kickoff_at?: string | null
          flash_prize_enabled?: boolean
          flash_prize_locked_at?: string | null
          flash_prize_note?: string | null
          id?: string
          last_kickoff_at?: string | null
          lock_at: string
          season_year: number
          status?: string
          sync_claimed_at?: string | null
          sync_failed_at?: string | null
          updated_at?: string
          week_number: number
        }
        Update: {
          created_at?: string
          finalized_at?: string | null
          first_kickoff_at?: string | null
          flash_prize_enabled?: boolean
          flash_prize_locked_at?: string | null
          flash_prize_note?: string | null
          id?: string
          last_kickoff_at?: string | null
          lock_at?: string
          season_year?: number
          status?: string
          sync_claimed_at?: string | null
          sync_failed_at?: string | null
          updated_at?: string
          week_number?: number
        }
        Relationships: []
      }
      org_memberships: {
        Row: {
          created_at: string | null
          id: string
          org_id: string
          role: string
          user_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          org_id: string
          role: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          org_id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_memberships_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          created_at: string | null
          id: string
          name: string
          tier: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          name: string
          tier?: string
        }
        Update: {
          created_at?: string | null
          id?: string
          name?: string
          tier?: string
        }
        Relationships: []
      }
      pool_memberships: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          created_at: string | null
          id: string
          pool_id: string
          role: string
          status: string
          user_id: string
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string | null
          id?: string
          pool_id: string
          role?: string
          status?: string
          user_id: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string | null
          id?: string
          pool_id?: string
          role?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pool_memberships_pool_id_fkey"
            columns: ["pool_id"]
            isOneToOne: false
            referencedRelation: "pools"
            referencedColumns: ["id"]
          },
        ]
      }
      pools: {
        Row: {
          archived_at: string | null
          created_at: string | null
          created_by: string | null
          id: string
          name: string
          org_id: string
          season_label: string | null
          settings: Json | null
          status: string
          type: string
          visibility: string
        }
        Insert: {
          archived_at?: string | null
          created_at?: string | null
          created_by?: string | null
          id?: string
          name: string
          org_id: string
          season_label?: string | null
          settings?: Json | null
          status?: string
          type: string
          visibility?: string
        }
        Update: {
          archived_at?: string | null
          created_at?: string | null
          created_by?: string | null
          id?: string
          name?: string
          org_id?: string
          season_label?: string | null
          settings?: Json | null
          status?: string
          type?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "pools_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string | null
          deactivated_at: string | null
          display_name: string | null
          email: string | null
          id: string
          is_super_admin: boolean | null
        }
        Insert: {
          created_at?: string | null
          deactivated_at?: string | null
          display_name?: string | null
          email?: string | null
          id: string
          is_super_admin?: boolean | null
        }
        Update: {
          created_at?: string | null
          deactivated_at?: string | null
          display_name?: string | null
          email?: string | null
          id?: string
          is_super_admin?: boolean | null
        }
        Relationships: []
      }
      site_settings: {
        Row: {
          key: string
          updated_at: string
          updated_by: string | null
          value: Json
        }
        Insert: {
          key: string
          updated_at?: string
          updated_by?: string | null
          value: Json
        }
        Update: {
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: Json
        }
        Relationships: [
          {
            foreignKeyName: "site_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      sq_games: {
        Row: {
          away_score: number | null
          away_team: string
          created_at: string | null
          current_clock: string | null
          current_period: number | null
          display_order: number | null
          espn_game_id: string | null
          game_name: string
          game_time: string | null
          halftime_away_score: number | null
          halftime_home_score: number | null
          halftime_payout: number | null
          home_score: number | null
          home_team: string
          id: string
          included: boolean
          normal_payout: number | null
          pays_halftime: boolean | null
          q1_away_score: number | null
          q1_home_score: number | null
          q3_away_score: number | null
          q3_home_score: number | null
          reverse_payout: number | null
          round: string
          sq_pool_id: string
          status: string | null
        }
        Insert: {
          away_score?: number | null
          away_team: string
          created_at?: string | null
          current_clock?: string | null
          current_period?: number | null
          display_order?: number | null
          espn_game_id?: string | null
          game_name: string
          game_time?: string | null
          halftime_away_score?: number | null
          halftime_home_score?: number | null
          halftime_payout?: number | null
          home_score?: number | null
          home_team: string
          id?: string
          included?: boolean
          normal_payout?: number | null
          pays_halftime?: boolean | null
          q1_away_score?: number | null
          q1_home_score?: number | null
          q3_away_score?: number | null
          q3_home_score?: number | null
          reverse_payout?: number | null
          round: string
          sq_pool_id: string
          status?: string | null
        }
        Update: {
          away_score?: number | null
          away_team?: string
          created_at?: string | null
          current_clock?: string | null
          current_period?: number | null
          display_order?: number | null
          espn_game_id?: string | null
          game_name?: string
          game_time?: string | null
          halftime_away_score?: number | null
          halftime_home_score?: number | null
          halftime_payout?: number | null
          home_score?: number | null
          home_team?: string
          id?: string
          included?: boolean
          normal_payout?: number | null
          pays_halftime?: boolean | null
          q1_away_score?: number | null
          q1_home_score?: number | null
          q3_away_score?: number | null
          q3_home_score?: number | null
          reverse_payout?: number | null
          round?: string
          sq_pool_id?: string
          status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sq_games_sq_pool_id_fkey"
            columns: ["sq_pool_id"]
            isOneToOne: false
            referencedRelation: "sq_pools"
            referencedColumns: ["id"]
          },
        ]
      }
      sq_pools: {
        Row: {
          col_numbers: number[] | null
          created_at: string | null
          event_type: string
          final_bonus_payout: number | null
          final_payout: number | null
          grid_size: number
          halftime_payout: number | null
          id: string
          mode: string | null
          numbers_locked: boolean | null
          per_change_payout: number | null
          pool_id: string
          public_slug: string | null
          q1_payout: number | null
          q3_payout: number | null
          reverse_scoring: boolean | null
          row_numbers: number[] | null
          scores_failed_at: string | null
          scores_synced_at: string | null
          scoring_mode: string | null
          win_moments: string[]
        }
        Insert: {
          col_numbers?: number[] | null
          created_at?: string | null
          event_type?: string
          final_bonus_payout?: number | null
          final_payout?: number | null
          grid_size?: number
          halftime_payout?: number | null
          id?: string
          mode?: string | null
          numbers_locked?: boolean | null
          per_change_payout?: number | null
          pool_id: string
          public_slug?: string | null
          q1_payout?: number | null
          q3_payout?: number | null
          reverse_scoring?: boolean | null
          row_numbers?: number[] | null
          scores_failed_at?: string | null
          scores_synced_at?: string | null
          scoring_mode?: string | null
          win_moments?: string[]
        }
        Update: {
          col_numbers?: number[] | null
          created_at?: string | null
          event_type?: string
          final_bonus_payout?: number | null
          final_payout?: number | null
          grid_size?: number
          halftime_payout?: number | null
          id?: string
          mode?: string | null
          numbers_locked?: boolean | null
          per_change_payout?: number | null
          pool_id?: string
          public_slug?: string | null
          q1_payout?: number | null
          q3_payout?: number | null
          reverse_scoring?: boolean | null
          row_numbers?: number[] | null
          scores_failed_at?: string | null
          scores_synced_at?: string | null
          scoring_mode?: string | null
          win_moments?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "sq_pools_pool_id_fkey"
            columns: ["pool_id"]
            isOneToOne: true
            referencedRelation: "pools"
            referencedColumns: ["id"]
          },
        ]
      }
      sq_score_changes: {
        Row: {
          away_score: number
          change_order: number
          created_at: string | null
          home_score: number
          id: string
          quarter_marker: string[] | null
          sq_game_id: string | null
        }
        Insert: {
          away_score: number
          change_order: number
          created_at?: string | null
          home_score: number
          id?: string
          quarter_marker?: string[] | null
          sq_game_id?: string | null
        }
        Update: {
          away_score?: number
          change_order?: number
          created_at?: string | null
          home_score?: number
          id?: string
          quarter_marker?: string[] | null
          sq_game_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sq_score_changes_sq_game_id_fkey"
            columns: ["sq_game_id"]
            isOneToOne: false
            referencedRelation: "sq_games"
            referencedColumns: ["id"]
          },
        ]
      }
      sq_squares: {
        Row: {
          claimed_at: string | null
          col_index: number
          id: string
          participant_name: string | null
          row_index: number
          sq_pool_id: string
          user_id: string | null
          verified: boolean | null
        }
        Insert: {
          claimed_at?: string | null
          col_index: number
          id?: string
          participant_name?: string | null
          row_index: number
          sq_pool_id: string
          user_id?: string | null
          verified?: boolean | null
        }
        Update: {
          claimed_at?: string | null
          col_index?: number
          id?: string
          participant_name?: string | null
          row_index?: number
          sq_pool_id?: string
          user_id?: string | null
          verified?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "sq_squares_sq_pool_id_fkey"
            columns: ["sq_pool_id"]
            isOneToOne: false
            referencedRelation: "sq_pools"
            referencedColumns: ["id"]
          },
        ]
      }
      sq_winners: {
        Row: {
          created_at: string | null
          id: string
          payout: number | null
          sq_game_id: string
          square_id: string | null
          win_type: string
          winner_name: string | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          payout?: number | null
          sq_game_id: string
          square_id?: string | null
          win_type: string
          winner_name?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          payout?: number | null
          sq_game_id?: string
          square_id?: string | null
          win_type?: string
          winner_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sq_winners_sq_game_id_fkey"
            columns: ["sq_game_id"]
            isOneToOne: false
            referencedRelation: "sq_games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sq_winners_square_id_fkey"
            columns: ["square_id"]
            isOneToOne: false
            referencedRelation: "sq_squares"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      account_holds: {
        Args: { p_user_id?: string }
        Returns: {
          kind: string
          name: string
          user_id: string
        }[]
      }
      bowl_save_entry_picks: {
        Args: {
          p_entrant_id: string
          p_entry_id: string
          p_entry_name: string
          p_picks: Json
          p_replace: boolean
          p_tiebreaker: number
        }
        Returns: Json
      }
      bowl_submit_entry: {
        Args: {
          p_bowl_pool_id: string
          p_email: string
          p_entry_name: string
          p_name: string
          p_picks: Json
          p_tiebreaker: number
        }
        Returns: Json
      }
      calculate_golf_entry_score: {
        Args: { p_entry_id: string }
        Returns: number
      }
      calculate_golfer_score: {
        Args: {
          p_made_cut: boolean
          p_round_1: number
          p_round_2: number
          p_round_3: number
          p_round_4: number
        }
        Returns: number
      }
      can_view_profile: { Args: { p_user_id: string }; Returns: boolean }
      delete_account: { Args: { p_user_id: string }; Returns: string }
      delete_sq_score_changes_from: {
        Args: {
          p_from_change_order: number
          p_include_final_types?: boolean
          p_sq_game_id: string
        }
        Returns: undefined
      }
      get_enabled_pool_types: { Args: never; Returns: Json }
      is_golf_picks_locked: { Args: { p_pool_id: string }; Returns: boolean }
      is_mm_pool_commissioner: {
        Args: { p_mm_pool_id: string }
        Returns: boolean
      }
      is_mm_pool_member: { Args: { p_mm_pool_id: string }; Returns: boolean }
      is_nd_season_commissioner: {
        Args: { p_season: number }
        Returns: boolean
      }
      is_org_admin: { Args: { p_org_id: string }; Returns: boolean }
      is_pool_commissioner: { Args: { p_pool_id: string }; Returns: boolean }
      is_pool_member: { Args: { p_pool_id: string }; Returns: boolean }
      is_pool_member_any_status: {
        Args: { p_pool_id: string }
        Returns: boolean
      }
      is_super_admin: { Args: never; Returns: boolean }
      replace_sq_game_winners: {
        Args: {
          p_filter_payout?: number
          p_filter_win_types?: string[]
          p_sq_game_id: string
          p_winners: Json
        }
        Returns: undefined
      }
      request_join_pool: { Args: { p_token: string }; Returns: Json }
      update_quarter_marker: {
        Args: {
          p_change_order: number
          p_quarters: string[]
          p_sq_game_id: string
        }
        Returns: undefined
      }
      user_org_ids: { Args: never; Returns: string[] }
      validate_join_link: { Args: { p_token: string }; Returns: Json }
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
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
