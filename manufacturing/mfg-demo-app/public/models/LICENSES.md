# 3D robot models

Visual meshes and kinematics (URDF joint origins, axes and limits) from the ROS-Industrial robot support packages.
They are used unmodified; the joint chain is rebuilt in `components/robot-models.ts`.

| Folder | Robot | Source package | Licence |
|---|---|---|---|
| `fanuc_m10ia/` | FANUC M-10iA | ros-industrial/fanuc (noetic-devel), `fanuc_m10ia_support` | BSD (Copyright (c) 2012-2015, TU Delft Robotics Institute) |
| `abb_irb2400/` | ABB IRB 2400 | ros-industrial/abb (noetic-devel), `abb_irb2400_support` | Apache-2.0 |
| `kuka_kr16/` | KUKA KR 16-2 | ros-industrial/kuka_experimental (melodic-devel), `kuka_kr16_support` | BSD (package.xml); repository LICENSE Apache-2.0 |

Robot names and brands belong to their owners; the models are used for illustration only.
