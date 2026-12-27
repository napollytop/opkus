import { Context } from "hono";
import { MenuModel } from "../../models/menu";

export async function getMenu(c: Context){


    try{
        const menus = await MenuModel.find().lean();
        return c.json({
            data: menus,
        })
    }catch(error){
        return c.json({
            "message": error,
        });
    }
}