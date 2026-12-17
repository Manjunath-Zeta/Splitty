import AppIntents
import Foundation
import Security
import SwiftUI

@available(iOS 16.0, *)
struct SplittyQuickExpenseShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: SplittyQuickExpense(),
            phrases: ["Add a quick expense in \(.applicationName)"],
            shortTitle: "Quick Expense",
            systemImageName: "plus.circle"
        )
    }
}

@available(iOS 16.0, *)
struct SplittyQuickExpense: AppIntent {
    static var title: LocalizedStringResource = "Quick Expense"
    static var description = IntentDescription("Enter and save a Splitty expense without opening the app.")
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    @Parameter(title: "Amount") var amount: Double?
    @Parameter(title: "Description") var expenseDescription: String?
    @Parameter(title: "Selection") var selection: String?
    @Parameter(title: "Share") var share: Double?

    static var parameterSummary: some ParameterSummary {
        Summary("Add a quick expense")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let service = QuickExpenseService.shared
        let session = try await service.session()

        let enteredAmount: Double?
        if let amount {
            enteredAmount = amount
        } else {
            enteredAmount = try await $amount.requestValue("How much was the expense?")
        }
        guard let enteredAmount, let total = Self.cents(enteredAmount), total > 0 else {
            throw QuickExpenseError.message("Enter a positive amount with at most two decimal places.")
        }

        let enteredDescription: String?
        if let expenseDescription {
            enteredDescription = expenseDescription
        } else {
            enteredDescription = try await $expenseDescription.requestValue("What was the expense for?")
        }
        let title = enteredDescription?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard !title.isEmpty else { throw QuickExpenseError.message("Enter a description for the expense.") }

        let account = try await service.account(session)
        let formattedAmount = (Double(total) / 100).formatted(.currency(code: account.currency))
        if #available(iOS 26.0, *) {
            try await requestConfirmation(snippetIntent: QuickExpenseReview(title, details: formattedAmount))
        } else {
            try await requestConfirmation(result: .result(dialog: "\(title), \(formattedAmount)"))
        }

        let selfMember = QuickExpenseMember(id: session.user.id, name: "You", local: false)
        var scopes = ["Personal"]
        if !account.friends.isEmpty { scopes.append("Split with friends") }
        if !account.groups.isEmpty { scopes.append("Split with a group") }
        let scope = try await choose(scopes, prompt: "How should this expense be split?")
        var participants = [selfMember]
        var group: QuickExpenseGroup?
        if scope == "Split with friends" {
            participants += try await chooseMembers(account.friends)
        } else if scope == "Split with a group" {
            let index = try await chooseIndex(account.groups.map(\.name), prompt: "Which group?")
            let selectedGroup = account.groups[index]
            group = selectedGroup
            let members = try await service.members(of: selectedGroup, session: session, friends: account.friends)
            guard !members.isEmpty else { throw QuickExpenseError.message("This group has no other members.") }
            let groupSplit = try await choose(["Everyone", "Choose people"], prompt: "Who is in this split?")
            if groupSplit == "Everyone" {
                participants += members
            } else {
                participants += try await chooseMembers(members)
            }
        }

        let payerIndex = try await chooseIndex(participants.map(\.name), prompt: "Who paid?")
        let payer = participants[payerIndex]
        let method = participants.count == 1
            ? "Equal shares"
            : try await choose(["Equal shares", "Exact amounts"], prompt: "How should the amount be divided?")

        var shares: [String: Int] = [:]
        var remaining = total
        for (index, person) in participants.enumerated() {
            if method == "Equal shares" {
                shares[person.id] = total / participants.count + (index < total % participants.count ? 1 : 0)
                continue
            }
            if index == participants.count - 1 {
                shares[person.id] = remaining
                break
            }
            let available = (Double(remaining) / 100).formatted(.currency(code: account.currency))
            let entered = try await $share.requestValue("How much is \(person.name)’s share? \(available) remains.")
            guard let split = Self.cents(entered), split <= remaining else {
                throw QuickExpenseError.message("Each share must be within the remaining amount and use at most two decimal places.")
            }
            shares[person.id] = split
            remaining -= split
        }

        let category = account.categories[try await chooseIndex(account.categories.map(\.label), prompt: "Which category?")]
        let splitSummary = group.map { "\($0.name), \(method)" } ?? (participants.count == 1 ? "Personal" : method)
        let summary = "\(formattedAmount) · \(category.label)\n\(splitSummary) · Paid by \(payer.name)"
        let shareSummary = participants.map { person in
            let amount = (Double(shares[person.id, default: 0]) / 100).formatted(.currency(code: account.currency))
            return "\(person.name) · \(amount)"
        }.joined(separator: "\n")
        if #available(iOS 26.0, *) {
            try await requestConfirmation(
                actionName: .add,
                snippetIntent: QuickExpenseReview(title, details: "\(summary)\n\(shareSummary)")
            )
        } else {
            try await requestConfirmation(result: .result(dialog: "\(title)\n\(summary)\n\(shareSummary)"), confirmationActionName: .add)
        }

        let payload = QuickExpensePayload(
            id: UUID().uuidString.lowercased(), description: title, amount: Double(total) / 100,
            date: Date().ISO8601Format(), category: category.id,
            payer_id: payer.local ? nil : payer.id, payer_friend_id: payer.local ? payer.id : nil,
            payer_name: payer.id == selfMember.id ? account.name : payer.name, group_id: group?.id,
            split_type: method == "Exact amounts" ? "unequal" : "equal",
            split_with: participants.dropFirst().map(\.id), split_details: shares.mapValues { Double($0) / 100 },
            is_personal: scope == "Personal"
        )
        try await service.save(payload, for: session.user.id)
        return .result(dialog: "Saved \(title) for \(formattedAmount).")
    }

    private static func cents(_ value: Double) -> Int? {
        let scaled = value * 100
        let rounded = scaled.rounded()
        guard scaled.isFinite, rounded >= 0, rounded <= 9_000_000_000_000,
              abs(scaled - rounded) < 0.0001 else { return nil }
        return Int(rounded)
    }

    private func choose(_ options: [String], prompt: IntentDialog) async throws -> String {
        guard let first = options.first else { throw QuickExpenseError.message("There are no available options.") }
        if options.count == 1 { return first }
        let value = try await $selection.requestDisambiguation(among: options, dialog: prompt)
        guard options.contains(value) else { throw CancellationError() }
        return value
    }

    private func chooseIndex(_ names: [String], prompt: IntentDialog) async throws -> Int {
        // Prefix with positions so people and groups with matching names stay distinguishable.
        let labels = names.enumerated().map { "\($0.offset + 1). \($0.element)" }
        let value = try await choose(labels, prompt: prompt)
        guard let index = labels.firstIndex(of: value) else { throw CancellationError() }
        return index
    }

    private func chooseMembers(_ available: [QuickExpenseMember]) async throws -> [QuickExpenseMember] {
        var remaining = available
        var selected: [QuickExpenseMember] = []
        while !remaining.isEmpty {
            let options = remaining.enumerated().map { "\($0.offset + 1). \($0.element.name)" }
            let done = "Done selecting people"
            let value = try await choose(selected.isEmpty ? options : options + [done], prompt: "Who should share this expense?")
            if value == done { break }
            guard let index = options.firstIndex(of: value) else { throw CancellationError() }
            selected.append(remaining.remove(at: index))
        }
        return selected
    }
}

@available(iOS 26.0, *)
struct QuickExpenseReview: SnippetIntent {
    static var title: LocalizedStringResource = "Expense Review"
    static var isDiscoverable = false

    @Parameter(title: "Expense") var expense: String
    @Parameter(title: "Details") var details: String

    init() {}

    init(_ expense: String, details: String) {
        self.expense = expense
        self.details = details
    }

    func perform() async throws -> some IntentResult & ShowsSnippetView {
        .result(view: VStack(alignment: .leading, spacing: 8) {
            Text(expense).font(.headline)
            Text(details).font(.subheadline).foregroundStyle(.secondary)
        }.frame(maxWidth: .infinity, alignment: .leading))
    }
}

private enum QuickExpenseError: LocalizedError {
    case message(String)
    case missingProfileDirectory

    var errorDescription: String? {
        switch self {
        case .message(let message): return message
        case .missingProfileDirectory: return "Group member names are unavailable."
        }
    }
}

private struct QuickExpenseSession: Decodable {
    struct User: Decodable { let id: String }
    let user: User
    let access_token: String
    let refresh_token: String
    let expires_at: TimeInterval?
}

private struct QuickExpenseMember {
    let id: String
    let name: String
    let local: Bool
}

private struct QuickExpenseGroup: Decodable {
    let id: String
    let name: String
    let archived_by: [String]?
}

private struct QuickExpenseCategory: Decodable {
    let id: String
    let label: String
}

private struct QuickExpenseAccount {
    let name: String
    let currency: String
    let friends: [QuickExpenseMember]
    let groups: [QuickExpenseGroup]
    let categories: [QuickExpenseCategory]
}

private struct QuickExpensePayload: Encodable {
    let id: String
    let description: String
    let amount: Double
    let date: String
    let category: String
    let payer_id: String?
    let payer_friend_id: String?
    let payer_name: String
    let group_id: String?
    let split_type: String
    let split_with: [String]
    let split_details: [String: Double]
    let is_personal: Bool
    let is_settlement = false
    let tags: [String] = []
}

private actor QuickExpenseService {
    static let shared = QuickExpenseService()

    private struct Friend: Decodable {
        let id: String
        let name: String
        let linked_user_id: String?
    }

    private struct Membership: Decodable {
        let group_id: String
        let user_id: String
    }

    private struct LocalMembership: Decodable {
        let friend: Friend
    }

    private struct Profile: Decodable {
        struct Preferences: Decodable {
            let currency: String?
            let hidden_categories: [String]?
        }
        let id: String
        let full_name: String?
        let preferences: Preferences?
    }

    private let keychainQuery: [String: Any] = {
        let key = Data("splitty-supabase-session-v1".utf8)
        return [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "app:no-auth",
            kSecAttrGeneric as String: key,
            kSecAttrAccount as String: key
        ]
    }()

    private var refreshTask: Task<QuickExpenseSession, Error>?

    func session() async throws -> QuickExpenseSession {
        let (data, stored) = try readSession()
        if (stored.expires_at ?? 0) > Date().timeIntervalSince1970 + 30 { return stored }
        if let refreshTask { return try await refreshTask.value }

        let task = Task { try await refresh(stored, originalData: data) }
        refreshTask = task
        defer { refreshTask = nil }
        return try await task.value
    }

    private func readSession() throws -> (Data, QuickExpenseSession) {
        var query = keychainQuery
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data,
              let session = try? JSONDecoder().decode(QuickExpenseSession.self, from: data) else {
            throw QuickExpenseError.message("Open Splitty and sign in to use Quick Expense.")
        }
        return (data, session)
    }

    private func refresh(_ stored: QuickExpenseSession, originalData: Data) async throws -> QuickExpenseSession {
        let response: Data
        do {
            response = try await request(
                "auth/v1/token", filters: ["grant_type": "refresh_token"],
                body: ["refresh_token": stored.refresh_token]
            )
        } catch {
            if let (_, latest) = try? readSession(),
               latest.user.id == stored.user.id, latest.access_token != stored.access_token {
                return latest
            }
            throw error
        }
        let refreshed = try JSONDecoder().decode(QuickExpenseSession.self, from: response)
        let (currentData, current) = try readSession()
        guard current.user.id == refreshed.user.id else {
            throw QuickExpenseError.message("Your Splitty account changed. Run Quick Expense again.")
        }
        if currentData != originalData { return current }
        // Update only an existing entry, so a completed sign-out cannot recreate it.
        let updated = SecItemUpdate(keychainQuery as CFDictionary, [kSecValueData as String: response] as CFDictionary)
        guard updated == errSecSuccess else {
            throw QuickExpenseError.message("Open Splitty and sign in to use Quick Expense.")
        }
        return refreshed
    }

    func account(_ session: QuickExpenseSession) async throws -> QuickExpenseAccount {
        let filter = "eq.\(session.user.id)"
        async let profile: [Profile] = rows("profiles", session, ["id": filter, "select": "id,full_name,preferences"])
        async let friends: [Friend] = rows("friends", session, ["user_id": filter, "select": "id,name,linked_user_id", "order": "name.asc,id.asc"])
        async let memberships: [Membership] = rows("group_members", session, ["user_id": filter, "select": "group_id,user_id"])
        async let categories: [QuickExpenseCategory] = rows("categories", session, ["user_id": filter, "select": "id,label", "order": "created_at.asc,id.asc"])
        let user = try await profile.first
        let groupIDs = try await memberships.map(\.group_id)
        let groups: [QuickExpenseGroup] = groupIDs.isEmpty ? [] : try await rows(
            "groups", session, ["id": "in.(\(groupIDs.joined(separator: ",")))", "select": "id,name,archived_by", "order": "name.asc,id.asc"]
        )
        var known = Set([session.user.id])
        let people = try await friends.compactMap { friend -> QuickExpenseMember? in
            let id = friend.linked_user_id ?? friend.id
            guard known.insert(id).inserted else { return nil }
            return QuickExpenseMember(id: id, name: friend.name, local: friend.linked_user_id == nil)
        }
        let hidden = user?.preferences?.hidden_categories ?? []
        let visibleCategories = try await categories.filter { !hidden.contains($0.id) }
        return QuickExpenseAccount(
            name: user?.full_name ?? "You", currency: user?.preferences?.currency ?? "USD",
            friends: people, groups: groups.filter { !($0.archived_by ?? []).contains(session.user.id) },
            categories: visibleCategories.isEmpty ? [QuickExpenseCategory(id: "general", label: "General")] : visibleCategories
        )
    }

    func members(of group: QuickExpenseGroup, session: QuickExpenseSession, friends: [QuickExpenseMember]) async throws -> [QuickExpenseMember] {
        let groupFilter = "eq.\(group.id)"
        async let memberships: [Membership] = rows(
            "group_members", session, ["group_id": groupFilter, "select": "group_id,user_id", "order": "user_id.asc"]
        )
        async let localContacts: [LocalMembership] = rows(
            "group_local_members", session, [
                "group_id": groupFilter,
                "select": "friend:friends!inner(id,name,linked_user_id)",
                "order": "friend_id.asc"
            ]
        )
        let ids = try await memberships.map(\.user_id).filter { $0 != session.user.id }
        let byID = Dictionary(uniqueKeysWithValues: friends.map { ($0.id, $0.name) })
        let unknown = ids.filter { byID[$0] == nil }
        var profiles: [Profile] = []
        if !unknown.isEmpty {
            do {
                let data = try await request(
                    "rest/v1/rpc/get_profile_display", session: session, body: ["profile_ids": unknown]
                )
                profiles = try JSONDecoder().decode([Profile].self, from: data)
            } catch QuickExpenseError.missingProfileDirectory {
                profiles = try await rows(
                    "profiles", session, ["id": "in.(\(unknown.joined(separator: ",")))", "select": "id,full_name"]
                )
            }
        }
        let profileNames = Dictionary(uniqueKeysWithValues: profiles.compactMap { person in
            person.full_name.map { (person.id, $0) }
        })
        let registered = ids.map { QuickExpenseMember(id: $0, name: byID[$0] ?? profileNames[$0] ?? "Group member", local: false) }
        var seen = Set(ids + [session.user.id])
        let contacts = try await localContacts.compactMap { membership -> QuickExpenseMember? in
            let friend = membership.friend
            let expenseID = friend.linked_user_id ?? friend.id
            guard seen.insert(expenseID).inserted else { return nil }
            return QuickExpenseMember(id: expenseID, name: friend.name, local: friend.linked_user_id == nil)
        }
        return registered + contacts
    }

    func save(_ payload: QuickExpensePayload, for userID: String) async throws {
        struct SaveRequest: Encodable {
            let payload: QuickExpensePayload
            let editing = false
            func encode(to encoder: Encoder) throws {
                var values = encoder.container(keyedBy: CodingKeys.self)
                try values.encode(payload, forKey: .payload)
                try values.encode(editing, forKey: .editing)
                try values.encodeNil(forKey: .frequency_name)
                try values.encodeNil(forKey: .schedule_id)
                try values.encodeNil(forKey: .expected_due)
            }
            enum CodingKeys: CodingKey { case payload, editing, frequency_name, schedule_id, expected_due }
        }
        struct Receipt: Decodable { let saved: Bool }
        let active = try await session()
        guard active.user.id == userID else {
            throw QuickExpenseError.message("Your Splitty account changed. Run Quick Expense again.")
        }
        let response = try await request("rest/v1/rpc/save_expense", session: active, body: SaveRequest(payload: payload))
        guard try JSONDecoder().decode(Receipt.self, from: response).saved else {
            throw QuickExpenseError.message("Splitty could not confirm the save. Check your recent expenses before retrying.")
        }
    }

    private func rows<T: Decodable>(_ table: String, _ session: QuickExpenseSession, _ filters: [String: String]) async throws -> [T] {
        let data = try await request("rest/v1/\(table)", filters: filters, session: session, body: Optional<String>.none)
        return try JSONDecoder().decode([T].self, from: data)
    }

    private func request<Body: Encodable>(
        _ path: String, filters: [String: String] = [:], session: QuickExpenseSession? = nil, body: Body?
    ) async throws -> Data {
        guard let address = Bundle.main.object(forInfoDictionaryKey: "SplittyAPIURL") as? String,
              let base = URL(string: address), base.scheme == "https", base.host != nil,
              let key = Bundle.main.object(forInfoDictionaryKey: "SplittyPublicAPIKey") as? String, !key.isEmpty,
              var components = URLComponents(url: base.appendingPathComponent(path), resolvingAgainstBaseURL: false) else {
            throw QuickExpenseError.message("Quick Expense is unavailable in this build.")
        }
        components.queryItems = filters.isEmpty ? nil : filters.map { URLQueryItem(name: $0.key, value: $0.value) }
        guard let url = components.url else { throw QuickExpenseError.message("Quick Expense is unavailable in this build.") }
        var request = URLRequest(url: url, timeoutInterval: 20)
        request.setValue(key, forHTTPHeaderField: "apikey")
        if let session { request.setValue("Bearer \(session.access_token)", forHTTPHeaderField: "Authorization") }
        if let body {
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder().encode(body)
        }
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (response as? HTTPURLResponse)?.statusCode
            if path == "rest/v1/rpc/get_profile_display", code == 404,
               let error = try? JSONDecoder().decode([String: String?].self, from: data),
               error["code"] == "PGRST202" {
                throw QuickExpenseError.missingProfileDirectory
            }
            let message = code == 401 || code == 403
                ? "Open Splitty and check that you are signed in and have access to this expense."
                : "Splitty could not complete the request. Check your recent expenses before retrying a save."
            throw QuickExpenseError.message(message)
        }
        return data
    }
}
