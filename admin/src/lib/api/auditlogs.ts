export interface AuditLog {
  id:         string
  actorId:    string
  actorEmail: string
  actorRole:  string
  action:     string
  entity:     string
  entityId?:  string
  meta?:      Record<string, unknown>
  ip?:        string
  userAgent?: string
  createdAt:  string
}
