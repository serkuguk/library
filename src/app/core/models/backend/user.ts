import {Roles} from "@core/models/role";

export interface User {
  login: string;
  name: string;
  role: Roles;
}
