import Foundation

/// Where the app talks to Green Cabinets' functions. Shared by Sender (the office email)
/// and PlansAPI (Price my plans), so the address and key live in one place.
enum SupabaseConfig {
    /// The Supabase functions root (the same project the website uses).
    static let functionsBase = URL(string: "https://cqkvrqkelzdctlloobos.supabase.co/functions/v1/")!
    /// The public (publishable) key the website also ships; it only allows calling these functions.
    static let publishableKey = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNxa3ZycWtlbHpkY3RsbG9vYm9zIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTEzNjc2NDUsImV4cCI6MjEwNjk0MzY0NX0.rM63zdRewZbq1Ix4XuJzEZBCUrvx6Tc_4GH8Dxud1pA"
}
