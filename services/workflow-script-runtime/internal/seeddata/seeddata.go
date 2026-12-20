// Package seeddata contains the embedded sample manifest model. The actual
// seed bytes live at the service root so `go:embed` can reference them.
// 包 seeddata 定义嵌入式示例清单模型。实际种子字节位于服务根目录，
// 以便 `go:embed` 引用。
package seeddata

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
)

// Sample is one auditable/evaluable example.
// Sample 是一个可审计、可求值的示例。
type Sample struct {
	ID            string          `json:"id"`
	Description   string          `json:"description"`
	Mode          string          `json:"mode"`
	Source        string          `json:"source"`
	Functions     []string        `json:"functions"`
	Scope         json.RawMessage `json:"scope"`
	Expected      json.RawMessage `json:"expected"`
	AuditOK       *bool           `json:"auditOk,omitempty"`
	ExpectedIssue string          `json:"expectedIssue,omitempty"`
}

// SampleFile is the JSON shape of seed/samples.json.
// SampleFile 是 seed/samples.json 的 JSON 形状。
type SampleFile struct {
	Version string   `json:"version"`
	Samples []Sample `json:"samples"`
}

// Parse parses and validates a sample manifest.
// Parse 解析并校验示例清单。
func Parse(data []byte) (*SampleFile, error) {
	if len(data) == 0 {
		return nil, fmt.Errorf("sample manifest is empty")
	}
	var file SampleFile
	dec := json.NewDecoder(bytes.NewReader(data))
	if err := dec.Decode(&file); err != nil {
		return nil, err
	}
	var extra any
	if err := dec.Decode(&extra); err == nil {
		return nil, fmt.Errorf("unexpected trailing JSON value")
	} else if !errors.Is(err, io.EOF) {
		return nil, err
	}
	seen := map[string]struct{}{}
	for i, sample := range file.Samples {
		if sample.ID == "" {
			return nil, fmt.Errorf("sample %d is missing id", i)
		}
		if _, exists := seen[sample.ID]; exists {
			return nil, fmt.Errorf("duplicate sample id %q", sample.ID)
		}
		seen[sample.ID] = struct{}{}
		if sample.Mode != "expression" && sample.Mode != "body" {
			return nil, fmt.Errorf("sample %q has an invalid mode", sample.ID)
		}
		if sample.Source == "" {
			return nil, fmt.Errorf("sample %q is missing source", sample.ID)
		}
		if len(sample.Scope) == 0 {
			return nil, fmt.Errorf("sample %q is missing scope", sample.ID)
		}
	}
	return &file, nil
}

// ExpectsAuditSuccess reports whether the sample should pass audit.
// ExpectsAuditSuccess 判断示例是否应通过审计。
func (s Sample) ExpectsAuditSuccess() bool {
	return s.AuditOK == nil || *s.AuditOK
}
