"""Build a local, native Kiln asset-review project. No provider calls."""
import argparse
import json
from pathlib import Path

from kiln_ai.datamodel import Project, Task, TaskOutput, TaskRun

AXES = ("identity", "hair_silhouette", "materials", "outfit_sidedness", "rig_and_motion", "web_ingest", "publication_rights")
STATUSES = {"pass", "fail", "unverified"}
CHECKS = {
    "identity": "Compare neutral front, three-quarter and profile against the approved face: tapered jaw, angular brows, red-brown eyes and closed, calm mouth.",
    "hair_silhouette": "Match lifted auburn forelock, layered strands and long nape; inspect rear, flyaways and actual chase camera. Reject solid ridged shell or exposed scalp artifacts.",
    "materials": "Compare matte skin, dark worn plates, antique bronze accents and red cloth under the same light; require actual texture maps, not just material names.",
    "outfit_sidedness": "Gray pelt only on anatomical left shoulder, asymmetrical wine sash on left hip, raised V collar and recognizable silhouette.",
    "rig_and_motion": "Require matching skeleton/skin weights plus observed Idle, Run, Roll and Attack, feet and facing correct, no deform/collar clipping.",
    "web_ingest": "Require actual self-contained GLB pipeline and Three.js browser test including actual gameplay camera and mobile; not just a render.",
    "publication_rights": "Record rights and source for each raw asset and derivatives specifically for the public project. No source or proof means unverified.",
}
PROMPT = (
    "Generate one original, stylized semi-realistic CyberWorld warrior, full body neutral A-pose. "
    "Keep the same identity across orthographic front, anatomical left, rear and anatomical right. "
    "Tapered angular jaw, strong angled brows, reddish-brown irises, relaxed closed mouth, deep auburn swept layered hair with long nape. "
    "Pelt on anatomical left shoulder only, burgundy quilted fabric and left hip sash, segmented charcoal plate with aged bronze edges and small jade details, raised V collar. "
    "Boots and hands visible, all limbs separated, no sword or FX, plain studio background. "
    "Target separated head/eyes/groom/cloth/rigid armor with editable bind pose and baked PBR maps. "
    "Do not mirror the outfit, merge weapon into fingers, bake highlights into albedo or use glossy plastic skin."
)
KNOWN = [
    ("warrior-study-v1", {
        "identity": ("fail", "Front/profile capture: thin brows, parted lips and wrong lower-face planes."),
        "hair_silhouette": ("fail", "Front and rear orbit: short, uniformly ridged rows instead of layered swept locks."),
        "materials": ("fail", "Three.js inspection: old armor sheen and undifferentiated solid surfaces do not match the reference."),
        "outfit_sidedness": ("fail", "Old green kit, low collar, no authored left pelt."),
        "rig_and_motion": ("unverified", "Body preview has existing rig and passed mission playback; new hero deformation not verified."),
        "web_ingest": ("pass", "Prior local revision loaded in Chromium and crossed the White Gate, with mobile viewport smoke."),
        "publication_rights": ("unverified", "No production candidate release record for the complete hero.")
    }),
    ("warrior-study-v2", {
        "identity": ("fail", "Neutral face shots: brow, mouth and jaw improved but the eyes and head profile still drift."),
        "hair_silhouette": ("fail", "Orbit check: longer nape and asymmetric locks, but silhouette and strand detail remain too stiff."),
        "materials": ("fail", "Comparison shows stock armor and insufficient cloth/metal look relative to the target."),
        "outfit_sidedness": ("fail", "V collar exists; matching left pelt and whole approved outfit are not present."),
        "rig_and_motion": ("unverified", "Existing body poses rendered; no revised full body or facial rig."),
        "web_ingest": ("unverified", "GLB loaded in offline Three.js inspector. Full mission on this exact V2 and mobile not established."),
        "publication_rights": ("unverified", "Review draft only, no production release record."),
    }),
]
def decision(checks):
    if set(checks) != set(AXES):
        raise ValueError("every rubric axis must be present")
    if any(status not in STATUSES or not evidence.strip() for status, evidence in checks.values()):
        raise ValueError("every axis needs a valid result and evidence")
    if any(status == "fail" for status, _ in checks.values()):
        return "revise"
    if any(status == "unverified" for status, _ in checks.values()):
        return "insufficient_evidence"
    return "ready_for_human_review"

def dumps(obj):
    return json.dumps(obj, ensure_ascii=False)

def write_sample(task, key, out, tag):
    record = TaskRun(parent=task, input=dumps({"candidate_id": key}),
                     output=TaskOutput(output=dumps(out)), tags=[tag])
    record.save_to_file()

def build(folder):
    path = folder.resolve()/"project.kiln"
    if path.exists():
        raise FileExistsError("Refusing to overwrite a Kiln project; use an empty folder.")
    p = Project(name="CyberWorld Warrior Asset Lab", path=path,
                description="Local briefs and draft visual reviews. No API, generation or shipping permission.")
    p.save_to_file()
    def schema(props, required=None):
        return {"type": "object", "properties": props,
                "required": list(props) if required is None else required,
                "additionalProperties": False}

    string = {"type": "string"}
    common = dumps(schema({"candidate_id": string, "evidence_summary": string}, ["candidate_id"]))
    brief_schema = dumps(schema({"prompt": string, "view_order": {"type": "array", "items": string},
                                 "target": string, "cloud_status": string}))
    check_schema = schema({"result": {"type": "string", "enum": sorted(STATUSES)}, "evidence": string})
    audit_schema = dumps(schema({
        "decision": {"type": "string", "enum": ["revise", "insufficient_evidence", "ready_for_human_review"]},
        "checks": schema({axis: check_schema for axis in AXES}),
        "provenance": string,
    }))
    brief = Task(parent=p, name="Warrior generation brief", input_json_schema=common, output_json_schema=brief_schema,
                 instruction="Write a provider-independent 3D production brief. Keep the character identity and shoulder/hip asymmetry, don't claim to generate a model or authorize cloud uploads.")
    brief.save_to_file()
    write_sample(brief, "entry-warrior-v3", {"prompt": PROMPT, "view_order": ["front","left","back","right"],
                 "target": "local review GLB; rig only after geometry approval",
                 "cloud_status": "not submitted"}, "draft-brief")
    audit = Task(parent=p, name="Warrior visual acceptance", input_json_schema=common, output_json_schema=audit_schema,
                 instruction="Score each criterion using supplied captures and technical evidence only. "
                 "If there is no evidence, mark unverified. Never approve based on the concept art or a successful load. "
                 "Use revise for any fail, insufficient_evidence for unknowns, and ready_for_human_review only when all pass. "
                 + " ".join(f"{axis}: {instruction}" for axis,instruction in CHECKS.items()))
    audit.save_to_file()
    for key, checks in KNOWN:
        write_sample(audit, key, {"decision": decision(checks), "checks":
                     {axis: {"result": state, "evidence": why} for axis,(state,why) in checks.items()},
                 "provenance": "Assistant observations of archived real Three.js captures; not human ratings or provider evals."}, "baseline-audit")
    loaded = Project.load_from_file(path)
    runs = {task.name: len(task.runs()) for task in loaded.tasks()}
    assert runs == {brief.name: 1, audit.name: 2}, runs
    print(f"Kiln project reloaded: {len(runs)} tasks, {sum(runs.values())} local records.")
    for key, checks in KNOWN:
        print(f"{key}: {decision(checks)}")
    return path

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output_folder", type=Path)
    build(parser.parse_args().output_folder)
