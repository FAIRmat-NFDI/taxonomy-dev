{{/*
Expand the name of the chart.
*/}}
{{- define "fairtaxonomy.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create a default fully qualified app name (truncated to 63 chars: DNS naming spec).
If the release name contains the chart name it is used as the full name.
*/}}
{{- define "fairtaxonomy.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{- define "fairtaxonomy.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Common labels
*/}}
{{- define "fairtaxonomy.labels" -}}
helm.sh/chart: {{ include "fairtaxonomy.chart" . }}
{{ include "fairtaxonomy.selectorLabels" . }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{/*
Selector labels
*/}}
{{- define "fairtaxonomy.selectorLabels" -}}
app.kubernetes.io/name: {{ include "fairtaxonomy.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{- define "fairtaxonomy.serviceAccountName" -}}
{{- if .Values.serviceAccount.create }}
{{- default (include "fairtaxonomy.fullname" .) .Values.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.serviceAccount.name }}
{{- end }}
{{- end }}

{{/*
Public URL: http(s)://<api_host>
*/}}
{{- define "fairtaxonomy.publicUrl" -}}
{{- $services := .Values.fairtaxonomy.config.services -}}
{{- printf "%s://%s" (ternary "https" "http" $services.https) $services.api_host -}}
{{- end }}

{{/*
Secrets: env var name of each entry of fairtaxonomy.secrets.
*/}}
{{- define "fairtaxonomy.secretEnv" -}}
session: SESSION_SECRET
githubClientSecret: GITHUB_CLIENT_SECRET
githubAppPrivateKey: GITHUB_APP_PRIVATE_KEY
keycloakClientSecret: OIDC_KEYCLOAK_CLIENT_SECRET
helmholtzClientSecret: OIDC_HELMHOLTZ_CLIENT_SECRET
vocabWebhook: VOCAB_WEBHOOK_SECRET
{{- end }}

{{/*
Name of the Secret holding one entry: its existingSecret, or <fullname>-<entry>-secret.
Usage: include "fairtaxonomy.secretName" (dict "root" . "name" "session")
*/}}
{{- define "fairtaxonomy.secretName" -}}
{{- $entry := index .root.Values.fairtaxonomy.secrets .name -}}
{{- if $entry.existingSecret -}}
{{- $entry.existingSecret -}}
{{- else -}}
{{- printf "%s-%s-secret" (include "fairtaxonomy.fullname" .root) (.name | kebabcase) -}}
{{- end -}}
{{- end }}

{{/*
Whether an entry is provided (existing Secret, value, or generated).
*/}}
{{- define "fairtaxonomy.secretProvided" -}}
{{- $entry := index .root.Values.fairtaxonomy.secrets .name -}}
{{- if or $entry.existingSecret $entry.value $entry.autoGenerate -}}true{{- end -}}
{{- end }}

{{/*
TLS hosts: explicit ingress.tls, else one generated for cert-manager.
*/}}
{{- define "fairtaxonomy.ingress.tls" -}}
{{- $ingress := .Values.fairtaxonomy.ingress -}}
{{- if $ingress.tls -}}
{{- toYaml $ingress.tls -}}
{{- else if $ingress.certManager.enabled -}}
- hosts:
    - {{ .Values.fairtaxonomy.config.services.api_host | quote }}
  secretName: {{ include "fairtaxonomy.fullname" . }}-tls
{{- end -}}
{{- end }}
