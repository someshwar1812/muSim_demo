"""Package only the muSim geometry and joint/site metadata required by the web viewer."""
import base64
import json
from pathlib import Path
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent
MODEL = ROOT / "muSim/musculoskeletal_model/musculoskeletal_model.xml"


def vector(element, name, default):
    return list(map(float, element.get(name, default).split()))


def build():
    xml = ET.parse(MODEL).getroot()
    assets = {mesh.attrib["name"]: mesh for mesh in xml.findall("asset/mesh")}
    bones, sites, joints = [], {}, []
    def walk(body, parent):
        index = len(bones)
        bone = dict(parent=parent, name=body.attrib["name"], pos=vector(body,"pos","0 0 0"),
                    quat=vector(body,"quat","1 0 0 0"), hinges=[])
        bones.append(bone)
        for joint in body.findall("joint"):
            bone["hinges"].append(dict(index=len(joints), axis=vector(joint,"axis","0 0 1"),
                                       pivot=vector(joint,"pos","0 0 0")))
            joints.append(joint.attrib["name"])
        geom = body.find("geom[@mesh]")
        if geom is not None:
            asset = assets[geom.attrib["mesh"]]
            binary = (MODEL.parent / asset.attrib["file"]).read_bytes()
            bone["mesh"] = base64.b64encode(binary).decode("ascii")
            bone["scale"] = vector(asset,"scale","1 1 1")
        for site in body.findall("site"):
            sites[site.attrib["name"]] = [index,vector(site,"pos","0 0 0")]
        for child in body.findall("body"):
            walk(child,index)
    for body in xml.findall("worldbody/body"):
        walk(body,-1)
    routes = [[sites[s.attrib["site"]] for s in tendon.findall("site")]
              for tendon in xml.findall("tendon/spatial")]
    payload = dict(bones=bones,joints=joints,routes=routes)
    output = ROOT / "arm_web/model.js"
    output.write_text("const MODEL = "+json.dumps(payload,separators=(",",":"))+";\n",encoding="utf-8")
    print(f"Packed {len(assets)} meshes, {len(joints)} joints and {len(routes)} muscle routes.")

if __name__ == "__main__":
    build()
