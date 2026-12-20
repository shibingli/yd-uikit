package eval

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/yd-uikit/workflow-script-runtime/internal/audit"
	"github.com/yd-uikit/workflow-script-runtime/internal/seeddata"
)

func TestSeedSamplesAuditAndEvaluate(t *testing.T) {
	data, err := os.ReadFile("../../seed/samples.json")
	if err != nil {
		t.Fatalf("read samples: %v", err)
	}
	samples, err := seeddata.Parse(data)
	if err != nil {
		t.Fatalf("parse samples: %v", err)
	}
	if len(samples.Samples) < 8 {
		t.Fatalf("expected at least 8 samples, got %d", len(samples.Samples))
	}

	engine := testEngine(t, nil, 0, 0)
	for _, sample := range samples.Samples {
		sample := sample
		t.Run(sample.ID, func(t *testing.T) {
			result := engine.Audit(sample.Source, audit.Mode(sample.Mode), sample.Functions)
			if sample.ExpectsAuditSuccess() {
				if !result.OK {
					t.Fatalf("expected audit success, got %+v", result.Issues)
				}
				raw, flowErr := evaluateRaw(t, engine, audit.Mode(sample.Mode), sample.Source, sample.Scope, sample.Functions)
				if flowErr != nil {
					t.Fatalf("evaluation failed: %+v", flowErr)
				}
				var actual, expected any
				if err := json.Unmarshal(raw, &actual); err != nil {
					t.Fatalf("decode actual: %v", err)
				}
				if err := json.Unmarshal(sample.Expected, &expected); err != nil {
					t.Fatalf("decode expected: %v", err)
				}
				if !reflect.DeepEqual(actual, expected) {
					t.Fatalf("got %s, want %s", raw, sample.Expected)
				}
				return
			}
			if result.OK {
				t.Fatalf("expected audit failure")
			}
			found := false
			for _, issue := range result.Issues {
				if issue.Code == sample.ExpectedIssue {
					found = true
				}
			}
			if !found {
				t.Fatalf("expected issue %s, got %+v", sample.ExpectedIssue, result.Issues)
			}
		})
	}
}

func TestSeedWorkflowExamples(t *testing.T) {
	paths, err := filepath.Glob("../../seed/workflows/*.json")
	if err != nil || len(paths) < 2 {
		t.Fatalf("expected at least two workflow seeds, got %v (%v)", paths, err)
	}
	engine := testEngine(t, nil, 0, 0)
	sawLoopJavascript := false
	sawConditionJavascript := false
	for _, path := range paths {
		path := path
		t.Run(filepath.Base(path), func(t *testing.T) {
			data, err := os.ReadFile(path)
			if err != nil {
				t.Fatalf("read workflow: %v", err)
			}
			var graph map[string]any
			decoder := json.NewDecoder(bytes.NewReader(data))
			decoder.UseNumber()
			if err := decoder.Decode(&graph); err != nil {
				t.Fatalf("decode workflow: %v", err)
			}
			if graph["version"] != json.Number("1") {
				t.Fatalf("workflow version must be 1")
			}
			nodes, ok := graph["nodes"].([]any)
			if !ok || len(nodes) == 0 {
				t.Fatalf("workflow has no nodes")
			}
			for _, rawNode := range nodes {
				node, _ := rawNode.(map[string]any)
				config, _ := node["config"].(map[string]any)
				if node["type"] == "loop" && config["conditionMode"] == "javascript" {
					sawLoopJavascript = true
				}
				if node["type"] == "condition" && config["mode"] == "javascript" {
					sawConditionJavascript = true
				}
			}
			scopes, ok := graph["seedScopes"].([]any)
			if !ok || len(scopes) == 0 {
				t.Fatalf("workflow has no seed scopes")
			}
			for _, rawScope := range scopes {
				seed, _ := rawScope.(map[string]any)
				source, _ := seed["source"].(string)
				mode, _ := seed["mode"].(string)
				scope, err := json.Marshal(seed["scope"])
				if err != nil {
					t.Fatalf("marshal scope: %v", err)
				}
				var functions []string
				if rawFunctions, ok := seed["functions"].([]any); ok {
					for _, function := range rawFunctions {
						if name, ok := function.(string); ok {
							functions = append(functions, name)
						}
					}
				}
				result := engine.Audit(source, audit.Mode(mode), functions)
				if !result.OK {
					t.Fatalf("seed scope for node %v failed audit: %+v", seed["nodeId"], result.Issues)
				}
				if _, flowErr := evaluateRaw(t, engine, audit.Mode(mode), source, scope, functions); flowErr != nil {
					t.Fatalf("seed scope for node %v failed evaluation: %+v", seed["nodeId"], flowErr)
				}
			}
		})
	}
	if !sawLoopJavascript {
		t.Fatalf("workflow seeds must demonstrate loop.conditionMode=javascript")
	}
	if !sawConditionJavascript {
		t.Fatalf("workflow seeds must demonstrate condition.mode=javascript")
	}
}
